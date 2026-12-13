package com.yuzhua.it;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.FileUploadDto;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.FileCleanup;
import com.yuzhua.service.FileStorageService;
import com.yuzhua.service.ObjectFileService;
import com.yuzhua.service.SeaweedStore;
import com.yuzhua.task.FileCleanupTask;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

@TestPropertySource(properties = "yuzhua.storage.enabled=true")
class ObjectFileIT extends MySqlITSupport {
    private static final byte[] GIF = "GIF89asample".getBytes(StandardCharsets.US_ASCII);
    private static final String ETAG = "mockTag";
    @Autowired private ObjectFileService files;
    @Autowired private FileStorageService storage;
    @Autowired private FileCleanup cleanup;
    @Autowired private TransactionTemplate tx;
    @MockitoBean private SeaweedStore store;
    @MockitoBean private FileCleanupTask scheduled;

    @BeforeEach
    void setupFile() {
        jdbc.update("DELETE FROM file_object");
        UserContext.set(clientUser());
        when(store.uploadUrl(anyString())).thenReturn("/storage/tmp/demo");
        when(store.accessUrl(anyString())).thenReturn("/storage/protected/demo");
        when(store.write(anyString(), anyString(), any())).thenReturn("committed");
        when(store.read(anyString(), eq(ETAG), eq(GIF.length))).thenReturn(GIF);
    }

    @AfterEach
    void clear() {
        UserContext.clear();
        ClinicContext.clear();
    }

    private String presign(String purpose) throws Exception {
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(GIF));
        return files.presign(new FileUploadDto.Presign(purpose, null, GIF.length, "image/gif", hash)).id();
    }

    private String confirm(String id) {
        return files.confirm(new FileUploadDto.Confirm(id, ETAG)).url();
    }

    private String state(String id) {
        return jdbc.queryForObject("SELECT state FROM file_object WHERE id=?", String.class, id);
    }

    @Test
    void httpUploadCanResumeAfterTokenExpiryOnlyForOriginalOwner() throws Exception {
        UserContext.clear();
        String first = loginToken(mockMvc, "ituser");
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(GIF));
        var begin = new FileUploadDto.Presign("BOOKING", 1L, GIF.length, "image/gif", hash);
        var result = mockMvc.perform(post("/common/upload/presign")
                        .header(authHeaderName(), bearer(first)).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(begin)))
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.data.expiresIn").value(300)).andReturn();
        String id = responseJson(result).path("data").path("id").asString();
        String finish = objectMapper.writeValueAsString(new FileUploadDto.Confirm(id, ETAG));
        jdbc.update("UPDATE sys_user SET token_version=token_version+1 WHERE id=?", IT_USER_ID);
        mockMvc.perform(post("/common/upload/confirm").header(authHeaderName(), bearer(first))
                        .contentType(MediaType.APPLICATION_JSON).content(finish))
                .andExpect(jsonPath("$.code").value(401));
        String renewed = loginToken(mockMvc, "ituser");
        String access = "/common/files/" + id + "/access";
        mockMvc.perform(post("/common/upload/confirm").header(authHeaderName(), bearer(renewed))
                        .contentType(MediaType.APPLICATION_JSON).content(finish))
                .andExpect(jsonPath("$.data.url").value("/api" + access));
        mockMvc.perform(get(access).servletPath(access)).andExpect(jsonPath("$.code").value(404));
        mockMvc.perform(get(access).servletPath(access).header(authHeaderName(), bearer(first)))
                .andExpect(jsonPath("$.code").value(401));
        mockMvc.perform(get(access).servletPath(access).header(authHeaderName(), bearer(renewed)))
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.data.url").value("/storage/protected/demo"));

        long target = createAppointment(mockMvc, renewed, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "检查")
                .path("data").path("id").asLong();
        UserContext.set(clientUser());
        tx.executeWithoutResult(s -> {
            jdbc.update("UPDATE appointment SET images=? WHERE id=?", "/api" + access, target);
            storage.bind("/api" + access, "BOOKING", target, 1L);
        });
        doctor(IT_DOCTOR_ID, 1);
        assertThat(files.access(id).url()).contains("protected");
        doctor(9100, 1);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        doctor(IT_DOCTOR_ID, 2);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
    }

    @Test
    void publicCatalogImagesFollowPublicationStatusAndTargetClinic() throws Exception {
        UserContext.set(new LoginUser(IT_USER_ID, "hq", null, null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null));
        String avatar = presign("DOCTOR");
        String avatarUrl = confirm(avatar);
        String cover = presign("NOTICE");
        String coverUrl = confirm(cover);
        assertThatThrownBy(() -> tx.executeWithoutResult(s ->
                storage.bind(avatarUrl, "DOCTOR", IT_DOCTOR_ID, 2L))).isInstanceOf(BizException.class);
        tx.executeWithoutResult(s -> {
            jdbc.update("UPDATE doctor SET avatar=? WHERE id=?", avatarUrl, IT_DOCTOR_ID);
            storage.bind(avatarUrl, "DOCTOR", IT_DOCTOR_ID, 1L);
            jdbc.update("INSERT INTO notice(id,clinic_id,title,cover) VALUES(888,1,'示例',?)", coverUrl);
            storage.bind(coverUrl, "NOTICE", 888L, 1L);
        });
        UserContext.clear();
        assertThat(files.access(cover).url()).contains("protected");
        assertThat(files.access(avatar).url()).contains("protected");
        jdbc.update("UPDATE notice SET status=2 WHERE id=888");
        jdbc.update("UPDATE doctor SET status=0 WHERE id=?", IT_DOCTOR_ID);
        assertThatThrownBy(() -> files.access(cover)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> files.access(avatar)).isInstanceOf(BizException.class);
    }

    private static void doctor(long id, long clinic) {
        LoginUser user = new LoginUser(id, "doctor", null, null, TokenType.ADMIN, UserRole.DOCTOR, id, 1, null);
        user.setClinicId(clinic);
        UserContext.set(user);
        ClinicContext.set(1, clinic);
    }

    @Test
    void recordImagesRespectReceivingClinicActiveGrantExpiryAndRevocation() throws Exception {
        doctor(IT_DOCTOR_ID, 1);
        String id = presign("RECORD");
        String url = confirm(id);
        tx.executeWithoutResult(s -> {
            jdbc.update("""
                    INSERT INTO medical_record(id,record_no,appointment_id,user_id,pet_id,doctor_id,
                        department_id,visit_date,diagnosis,images,clinic_id)
                    VALUES (201,'TEST',211,?,?,?,9001,CURDATE(),'test',?,1)
                    """, IT_USER_ID, FIRST_PET_ID, IT_DOCTOR_ID, url);
            storage.bind(url, "RECORD", 201L, 1L);
        });
        assertThat(files.access(id).url()).contains("protected");
        var reception = new LoginUser(IT_USER_ID, "desk", null, null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null);
        reception.setClinicId(1L);
        UserContext.set(reception);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        reception.setClinicId(null);
        ClinicContext.clear();
        assertThat(files.access(id).url()).contains("protected");
        UserContext.set(clientUser());
        assertThat(files.access(id).url()).contains("protected");

        doctor(9100, 1);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        jdbc.update("""
                INSERT INTO consult_session(id,user_id,pet_id,doctor_id,clinic_id,status,start_time)
                VALUES (202,?,?,9100,1,1,NOW())
                """, IT_USER_ID, FIRST_PET_ID);
        assertThat(files.access(id).url()).contains("protected");
        doctor(9100, 2);
        jdbc.update("UPDATE consult_session SET clinic_id=2 WHERE id=202");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        jdbc.update("""
                INSERT INTO clinical_access_grant(workspace_id,clinic_id,user_id,pet_id,doctor_id,consult_session_id)
                VALUES (1,2,?,?,9100,202)
                """, IT_USER_ID, FIRST_PET_ID);
        assertThat(files.access(id).url()).contains("protected");
        jdbc.update("UPDATE consult_session SET start_time=NOW()-INTERVAL 24 HOUR WHERE id=202");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        jdbc.update("UPDATE consult_session SET start_time=NOW() WHERE id=202");
        jdbc.update("UPDATE clinical_access_grant SET revoked_at=NOW() WHERE consult_session_id=202");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM clinical_access_log WHERE doctor_id=9100 AND pet_id=?",
                Integer.class, FIRST_PET_ID)).isEqualTo(1);
    }

    @Test
    void reviewVisibilityAndAnonymityControlPublicImageAndProfileAccess() throws Exception {
        String avatar = presign("PROFILE");
        String profileUrl = confirm(avatar);
        String review = presign("REVIEW");
        String reviewUrl = confirm(review);
        tx.executeWithoutResult(s -> {
            jdbc.update("UPDATE sys_user SET avatar=? WHERE id=?", profileUrl, IT_USER_ID);
            storage.bind(profileUrl, "PROFILE", IT_USER_ID, null);
            jdbc.update("""
                    INSERT INTO doctor_review(id,appointment_id,user_id,doctor_id,department_id,images,clinic_id)
                    VALUES (411,412,?,?,9001,?,1)
                    """, IT_USER_ID, IT_DOCTOR_ID, reviewUrl);
            storage.bind(reviewUrl, "REVIEW", 411L, 1L);
        });
        UserContext.clear();
        assertThat(files.access(review).url()).contains("protected");
        assertThat(files.access(avatar).url()).contains("protected");
        jdbc.update("UPDATE doctor_review SET is_anonymous=1 WHERE id=411");
        assertThatThrownBy(() -> files.access(avatar)).isInstanceOf(BizException.class);
        assertThat(files.access(review).url()).contains("protected");
        jdbc.update("UPDATE doctor_review SET status=0 WHERE id=411");
        assertThatThrownBy(() -> files.access(review)).isInstanceOf(BizException.class);
        UserContext.set(clientUser());
        assertThat(files.access(avatar).url()).contains("protected");
        assertThat(files.access(review).url()).contains("protected");
        jdbc.update("UPDATE doctor_review SET deleted=1 WHERE id=411");
        assertThatThrownBy(() -> files.access(review)).isInstanceOf(BizException.class);
    }

    @Test
    void onlyOriginalConsultingDoctorAtThatClinicCanAccessSessionAttachments() throws Exception {
        String id = presign("CONSULT");
        String url = confirm(id);
        tx.executeWithoutResult(s -> {
            jdbc.update("""
                    INSERT INTO consult_session(id,user_id,pet_id,doctor_id,clinic_id,images)
                    VALUES (202,?,?,?,1,?)
                    """, IT_USER_ID, FIRST_PET_ID, IT_DOCTOR_ID, url);
            storage.bind(url, "CONSULT", 202L, 1L);
        });
        doctor(IT_DOCTOR_ID, 1);
        assertThat(files.access(id).url()).contains("protected");
        doctor(IT_DOCTOR_ID, 2);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        doctor(9100, 1);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        doctor(IT_DOCTOR_ID, 1);
        jdbc.update("UPDATE consult_session SET moderate_status=1 WHERE id=202");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
    }

    @Test
    void expiredWorkspaceAndForeignClinicCannotIssueOrFinishUploads() throws Exception {
        jdbc.update("INSERT INTO demo_workspace (id,state,expires_at) VALUES (701,'ACTIVE',NOW()+INTERVAL 1 HOUR)");
        try {
            LoginUser visitor = clientUser();
            visitor.setWorkspaceId(701);
            UserContext.set(visitor);
            ClinicContext.set(701, null);
            assertThatThrownBy(() -> files.presign(new FileUploadDto.Presign(
                    "BOOKING", 1L, GIF.length, "image/gif", "0".repeat(64)))).isInstanceOf(BizException.class);
            String id = presign("PET");
            jdbc.update("UPDATE demo_workspace SET state='CLOSING' WHERE id=701");
            assertThatThrownBy(() -> confirm(id)).isInstanceOf(BizException.class);
            assertThatThrownBy(() -> presign("PET")).isInstanceOf(BizException.class);
            verify(store, never()).write(anyString(), anyString(), any());
        } finally {
            jdbc.update("DELETE FROM file_object WHERE workspace_id=701");
            jdbc.update("DELETE FROM demo_workspace WHERE id=701");
        }
    }

    @Test
    void roleAndWorkspaceReauthenticationAndTransactionalBinding() throws Exception {
        String id = presign("PET");
        assertThat(state(id)).isEqualTo("PENDING");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        UserContext.set(new LoginUser(IT_USER_ID, "admin", null, null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null));
        assertThatThrownBy(() -> confirm(id)).isInstanceOf(BizException.class);
        UserContext.set(clientUser());
        String url = confirm(id);
        assertThat(confirm(id)).isEqualTo(url);
        verify(store).write(eq("protected/1/" + id), eq("image/gif"), eq(GIF));
        ClinicContext.set(2, null);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        ClinicContext.clear();
        UserContext.clear();
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        UserContext.set(clientUser());
        tx.executeWithoutResult(status -> {
            storage.bind(url, "PET", FIRST_PET_ID, null);
            status.setRollbackOnly();
        });
        assertThat(state(id)).isEqualTo("VERIFIED");
        tx.executeWithoutResult(status -> {
            jdbc.update("UPDATE pet SET avatar=? WHERE id=?", url, FIRST_PET_ID);
            storage.bind(url, "PET", FIRST_PET_ID, null);
        });
        assertThat(state(id)).isEqualTo("BOUND");
        assertThat(files.access(id).url()).contains("protected");
        assertThatThrownBy(() -> tx.executeWithoutResult(s -> storage.bind(url, "PET", FIRST_PET_ID + 1, null)))
                .isInstanceOf(BizException.class);
        jdbc.update("UPDATE pet SET avatar=NULL WHERE id=?", FIRST_PET_ID);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
    }

    @Test
    void mismatchedDigestOrObjectVersionCannotBePublishedAndExpiredFilesAreCollected() throws Exception {
        String id = presign("BOOKING");
        when(store.read(anyString(), eq(ETAG), eq(GIF.length))).thenReturn(new byte[GIF.length]);
        assertThatThrownBy(() -> confirm(id)).isInstanceOf(BizException.class);
        verify(store, never()).write(anyString(), anyString(), any());
        assertThat(state(id)).isEqualTo("PENDING");
        when(store.read(anyString(), eq(ETAG), eq(GIF.length))).thenReturn(GIF);
        String url = confirm(id);
        assertThatThrownBy(() -> files.confirm(new FileUploadDto.Confirm(id, "other"))).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> tx.executeWithoutResult(s -> storage.bind(url, "PET", FIRST_PET_ID, null)))
                .isInstanceOf(BizException.class);
        jdbc.update("UPDATE file_object SET created_at=NOW() - INTERVAL 25 HOUR WHERE id=?", id);
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        cleanup.sweep();
        verify(store).delete("tmp/1/" + id);
        verify(store).delete("protected/1/" + id);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM file_object", Integer.class)).isZero();
    }

    @Test
    void messageHiddenOrSessionModeratedRevokesFurtherAccessAndCleanupKeepsBoundContent() throws Exception {
        String id = presign("MESSAGE");
        String url = confirm(id);
        tx.executeWithoutResult(s -> {
            jdbc.update("INSERT INTO consult_session (id,user_id,doctor_id,pet_id) VALUES (1,?,?,?)",
                    IT_USER_ID, IT_DOCTOR_ID, FIRST_PET_ID);
            jdbc.update("""
                    INSERT INTO consult_message (id,session_id,sender_id,sender_role,msg_type,content)
                    VALUES (1,1,?,'USER','IMAGE',?)
                    """, IT_USER_ID, url);
            storage.bind(url, "MESSAGE", 1L, 1L);
        });
        assertThat(files.access(id).url()).contains("protected");
        jdbc.update("UPDATE consult_message SET hidden=1 WHERE id=1");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        jdbc.update("UPDATE consult_message SET hidden=0 WHERE id=1");
        jdbc.update("UPDATE consult_session SET moderate_status=1 WHERE id=1");
        assertThatThrownBy(() -> files.access(id)).isInstanceOf(BizException.class);
        jdbc.update("UPDATE file_object SET created_at=NOW() - INTERVAL 25 HOUR WHERE id=?", id);
        cleanup.sweep();
        verify(store).delete("tmp/1/" + id);
        verify(store, never()).delete("protected/1/" + id);
        assertThat(state(id)).isEqualTo("BOUND");
    }
}
