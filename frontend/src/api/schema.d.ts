export interface paths {
    "/admin/appointment/follow-ups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["visitFollowUps"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminAppointmentPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/refunds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["refundEntries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminAppointmentDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminAppointmentAccept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminAppointmentCancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/check-in": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminAppointmentCheckIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/finish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminAppointmentFinish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/follow-up": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["recordVisitFollowUp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/appointment/{id}/refunds/{number}/recheck": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["recheckRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminAuthLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminAuthChangePassword"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/auth/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminAuthProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/clinic/{id}/services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminClinicServices"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/message/{msgId}/hidden": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminConsultHideMessage"];
        trace?: never;
    };
    "/admin/consult/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/referral/{appointmentId}/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultReferralSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/unread": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultUnread"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminConsultAccept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/{id}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminConsultClose"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminConsultMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/consult/{id}/moderate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminConsultModerate"];
        trace?: never;
    };
    "/admin/department": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminDepartmentCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/department/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminDepartmentList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/department/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminDepartmentPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/department/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminDepartmentUpdate"];
        post?: never;
        delete: operations["adminDepartmentRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/department/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminDepartmentChangeStatus"];
        trace?: never;
    };
    "/admin/doctor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminDoctorCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/doctor/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminDoctorPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/doctor/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminDoctorDetail"];
        put: operations["adminDoctorUpdate"];
        post?: never;
        delete: operations["adminDoctorRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/doctor/{id}/refresh-stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminDoctorRefreshStats"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/doctor/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminDoctorChangeStatus"];
        trace?: never;
    };
    "/admin/notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminNoticeCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/notice/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminNoticePage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/notice/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminNoticeDetail"];
        put: operations["adminNoticeUpdate"];
        post?: never;
        delete: operations["adminNoticeRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/notice/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminNoticeChangeStatus"];
        trace?: never;
    };
    "/admin/pet/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminPetPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/pet/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminPetUpdate"];
        post?: never;
        delete: operations["adminPetRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/pet/{id}/clinical": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminPetClinical"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/record/appointment/{appointmentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminRecordOfAppointment"];
        put?: never;
        post: operations["adminRecordSave"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/record/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminRecordPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/record/pet/{petId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminPetRecordHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/record/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminRecordDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/review/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminReviewPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/review/{id}/reply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminReviewReply"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/review/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminReviewChangeStatus"];
        trace?: never;
    };
    "/admin/schedule": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminScheduleCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/batch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminScheduleBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminSchedulePage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminScheduleUpdate"];
        post?: never;
        delete: operations["adminScheduleRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/{id}/cancel-clinic": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["adminScheduleCancelClinic"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/{id}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminScheduleResume"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/schedule/{id}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["adminScheduleStop"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminStatsDashboard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/user/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminUserPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/user/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminUserDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/user/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["adminUserChangeStatus"];
        trace?: never;
    };
    "/client/appointment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAppointmentCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientAppointmentPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAppointmentResolve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientAppointmentDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAppointmentCancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/{id}/pay": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAppointmentPay"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/appointment/{id}/record": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientAppointmentRecord"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAuthLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["clientAuthChangePassword"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/auth/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientAuthProfile"];
        put: operations["clientAuthUpdateProfile"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientAuthRegister"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/clinics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientClinics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/departments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogDepartments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/doctors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogDoctors"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/doctors/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogDoctorDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/doctors/{id}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogDoctorReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/doctors/{id}/schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogDoctorSchedules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/home": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogHome"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/notices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogNotices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/notices/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientCatalogNoticeDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/catalog/services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientServices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/clinical-grants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listClinicalGrants"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/clinical-grants/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["revokeClinicalGrant"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/referral/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientConsultRevokeReferral"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientConsultSessions"];
        put?: never;
        post: operations["clientConsultCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientConsultDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/unread": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientConsultUnread"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/{id}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientConsultClose"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/consult/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientConsultMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientPaymentStart"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/payments/{payNo}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientPaymentQuery"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/pet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientPetList"];
        put?: never;
        post: operations["clientPetCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/pet/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["clientPetUpdate"];
        post?: never;
        delete: operations["clientPetRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/record/page": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientRecordPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/record/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["clientRecordDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/client/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["clientReviewSubmit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/common/demo/{role}/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["showcaseLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/common/files/{id}/access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["commonFileAccess"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/common/upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["commonUploadUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/common/upload/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["commonFileConfirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/common/upload/presign": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["commonFilePresign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/payment/callback/{channel}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["paymentCallback"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AckFrame: {
            message: components["schemas"]["ConsultMessageVo"];
            requestId: string;
            sessionId: number;
            type: "ACK";
        };
        AdminDoctorDetailVo: {
            appointmentCount?: number;
            avatar?: string;
            consultationFee?: number;
            createTime?: string;
            departmentIcon?: string;
            departmentId: number;
            departmentName?: string;
            gender?: number;
            id: number;
            introduction?: string;
            name: string;
            onlineStatus?: number;
            phone?: string;
            rating?: number;
            reviewCount?: number;
            sort?: number;
            specialty?: string;
            status?: components["schemas"]["EnableStatus"];
            title?: string;
            workYears?: number;
        };
        AdminProfileVo: {
            avatar?: string;
            departmentName?: string;
            doctorId?: number;
            doctorName?: string;
            id: number;
            name?: string;
            role?: components["schemas"]["UserRole"];
            typ: components["schemas"]["TokenType"];
            username: string;
        };
        AdminRole: "ADMIN" | "DOCTOR";
        AppointmentForm: {
            conditionVersion?: string;
            doctorId: number;
            images?: string;
            petId: number;
            referralId?: number;
            scheduleId: number;
            serviceItemId?: number;
            shareHistory?: boolean;
            shareSummary?: boolean;
            symptom: string;
        };
        AppointmentStatus: 0 | 1 | 2 | 3 | 4;
        AppointmentVo: {
            acceptTime?: string;
            addressSnapshot?: string;
            amount?: number;
            appointmentDate: string;
            bookingCutoff?: string;
            cancelBy?: components["schemas"]["CancelSource"];
            cancelReason?: string;
            cancelTime?: string;
            checkedInAt?: string;
            checkinDeadline?: string;
            checkinOpenAt?: string;
            checkinStatus: string;
            clinicId?: number;
            clinicName?: string;
            clinicPhone?: string;
            consultType?: components["schemas"]["ConsultType"];
            createTime?: string;
            currentAddress?: string;
            departmentId: number;
            departmentName?: string;
            doctorAvatar?: string;
            doctorId: number;
            doctorName?: string;
            doctorTitle?: string;
            endTime?: string;
            finishTime?: string;
            handoverPending?: boolean;
            id: number;
            images?: string;
            isReviewed?: number;
            orderNo: string;
            payDeadline?: string;
            payStatus?: components["schemas"]["PayStatus"];
            payTime?: string;
            payType?: string;
            paymentChannel?: "MOCK" | "ALIPAY" | "UNAVAILABLE";
            paymentEnabled: boolean;
            paymentState?: string;
            period?: components["schemas"]["SchedulePeriod"];
            petAvatar?: string;
            petBreed?: string;
            petId: number;
            petName?: string;
            petSpecies?: string;
            queueNo?: number;
            recordId?: number;
            refundStatus?: string;
            scheduleId?: number;
            serverTime: string;
            serviceItemId?: number;
            serviceName?: string;
            startTime?: string;
            status?: components["schemas"]["AppointmentStatus"];
            symptom?: string;
            userId: number;
            userNickname?: string;
            userPhone?: string;
        };
        AuthFrame: {
            sessionId?: number;
            token: string;
            type: "AUTH";
        };
        CancelForm: {
            reason?: string;
        };
        CancelSource: "USER" | "DOCTOR" | "ADMIN" | "CLINIC" | "SYSTEM";
        ChangePassword: {
            newPassword: string;
            oldPassword: string;
        };
        ChatFrame: {
            clientMessageId?: string;
            content?: string;
            msgType?: components["schemas"]["ConsultMsgType"];
            requestId?: string;
            serviceItemId?: number;
            sessionId: number;
            type: "CHAT";
        };
        Clinic: {
            address: string;
            area: string;
            id: number;
            latitude: number;
            longitude: number;
            name: string;
            phone: string;
            serviceItemIds: number[];
            status: number;
        };
        ClinicCancellationVo: {
            closed: number[];
            manual: number[];
            refunded: number[];
        };
        ClinicalPetVo: {
            ageMonth?: number;
            allergy?: string;
            birthday?: string;
            breed?: string;
            dewormFlag?: number;
            gender?: number;
            id: number;
            isNeutered?: number;
            medicalHistory?: string;
            name: string;
            species: string;
            vaccineStatus?: number;
            weight?: number;
        };
        Confirm: {
            etag: string;
            id: string;
        };
        ConsultCloseForm: {
            summary?: string;
        };
        ConsultForm: {
            doctorId: number;
            images?: string;
            petId: number;
            shareHistory?: boolean;
            symptom: string;
        };
        ConsultMessageVo: {
            clientMessageId?: string;
            content: string;
            createTime?: string;
            hidden?: number;
            hiddenBy?: number;
            hiddenReason?: string;
            hiddenTime?: string;
            id: number;
            isRead?: number;
            msgType: components["schemas"]["ConsultMsgType"];
            senderAvatar?: string;
            senderId: number;
            senderName?: string;
            senderRole: components["schemas"]["ConsultSenderRole"];
            serviceItemId?: number;
            sessionId: number;
        };
        ConsultModerateForm: {
            moderateStatus: components["schemas"]["ConsultModerationStatus"];
            reason?: string;
        };
        ConsultModerationStatus: 0 | 1 | 2;
        ConsultMsgType: "TEXT" | "IMAGE" | "SUGGEST" | "SYSTEM";
        ConsultSenderRole: "USER" | "DOCTOR" | "SYSTEM";
        ConsultSessionStatus: 0 | 1 | 2;
        ConsultSessionVo: {
            appointmentId?: number;
            clinicId?: number;
            createTime?: string;
            doctorAvatar?: string;
            doctorId: number;
            doctorName?: string;
            doctorUnavailable: boolean;
            doctorUnread?: number;
            endTime?: string;
            id: number;
            images?: string;
            lastMessage?: string;
            lastMessageTime?: string;
            moderateBy?: number;
            moderateReason?: string;
            moderateStatus?: components["schemas"]["ConsultModerationStatus"];
            moderateTime?: string;
            myUnread?: number;
            petId: number;
            petName?: string;
            startTime?: string;
            status?: components["schemas"]["ConsultSessionStatus"];
            summary?: string;
            symptom: string;
            userId: number;
            userNickname?: string;
            userPhone?: string;
            userUnread?: number;
        };
        ConsultType: 1 | 2;
        ConsultWsClientFrame: components["schemas"]["AuthFrame"] | components["schemas"]["SubscribeFrame"] | components["schemas"]["ChatFrame"] | components["schemas"]["ReadFrame"] | components["schemas"]["PingFrame"];
        ConsultWsServerFrame: components["schemas"]["ReadyFrame"] | components["schemas"]["HistoryFrame"] | components["schemas"]["MsgFrame"] | components["schemas"]["AckFrame"] | components["schemas"]["ReadReceiptFrame"] | components["schemas"]["PresenceFrame"] | components["schemas"]["SessionFrame"] | components["schemas"]["MessageVisibilityFrame"] | components["schemas"]["ModerationFrame"] | components["schemas"]["ErrorFrame"] | components["schemas"]["PongFrame"];
        DailySettlementVo: {
            clinicCancelled: number;
            net: number;
            patientCancelled: number;
            received: number;
            refunded: number;
            refunding: number;
            timedOut: number;
        };
        DailyTrendItemVo: {
            cnt: number;
            day: string;
            income: number;
        };
        DashboardVo: {
            days: number;
            deptDist: components["schemas"]["NamedCountVo"][];
            onlineDoctors: number;
            reviewPendingReply: number;
            settlement?: components["schemas"]["DailySettlementVo"];
            statusDist: components["schemas"]["StatusCountVo"][];
            todayAccepted: number;
            todayFinished: number;
            todayIncome: number;
            todayOrders: number;
            todayPending: number;
            topDoctors: components["schemas"]["NamedCountVo"][];
            totalDoctors: number;
            totalPets: number;
            totalUsers: number;
            trend: components["schemas"]["DailyTrendItemVo"][];
            unpaidTimeoutRisk: number;
        };
        DepartmentForm: {
            code?: string;
            description?: string;
            icon?: string;
            name: string;
            sort?: number;
            status?: components["schemas"]["EnableStatus"];
        };
        DepartmentVo: {
            code: string;
            createTime?: string;
            description?: string;
            icon?: string;
            id: number;
            name: string;
            sort?: number;
            status?: components["schemas"]["EnableStatus"];
        };
        DoctorForm: {
            avatar?: string;
            clinicId?: number;
            consultationFee?: number;
            departmentId: number;
            gender?: number;
            introduction?: string;
            name: string;
            phone?: string;
            sort?: number;
            specialty?: string;
            status?: components["schemas"]["EnableStatus"];
            title?: string;
            workYears?: number;
        };
        DoctorVo: {
            appointmentCount?: number;
            avatar?: string;
            bookableRemain?: number;
            clinicId?: number;
            consultationFee?: number;
            createTime?: string;
            departmentIcon?: string;
            departmentId: number;
            departmentName?: string;
            gender?: number;
            id: number;
            introduction?: string;
            name: string;
            nextSlotDate?: string;
            nextSlotPeriod?: components["schemas"]["SchedulePeriod"];
            nextSlotRemain?: number;
            onlineStatus?: number;
            rating?: number;
            reviewCount?: number;
            sort?: number;
            specialty?: string;
            status?: components["schemas"]["EnableStatus"];
            title?: string;
            workYears?: number;
        };
        EmptyResult: {
            code: number;
            msg: string;
        };
        EnableStatus: 0 | 1;
        EnableStatusUpdateForm: {
            status: components["schemas"]["EnableStatus"];
        };
        ErrorFrame: {
            msg: string;
            requestId?: string;
            type: "ERROR";
        };
        FollowUpForm: {
            cancel: boolean;
            note: string;
        };
        Grant: {
            appointmentId?: number;
            id: number;
            petId: number;
            sessionId?: number;
        };
        HistoryFrame: {
            messages: components["schemas"]["ConsultMessageVo"][];
            sessionId: number;
            type: "HISTORY";
        };
        HomeVo: {
            departments: components["schemas"]["DepartmentVo"][];
            doctors: components["schemas"]["DoctorVo"][];
            notices: components["schemas"]["NoticeVo"][];
        };
        Item: {
            id: number;
            name: string;
        };
        Login: {
            password: string;
            username: string;
        };
        LoginVo: {
            avatar?: string;
            clinicId?: number;
            departmentName?: string;
            doctorId?: number;
            doctorName?: string;
            email?: string;
            id: number;
            name?: string;
            phone?: string;
            role?: components["schemas"]["UserRole"];
            token?: string;
            typ: components["schemas"]["TokenType"];
            username: string;
        };
        MedicalRecordForm: {
            advice?: string;
            chiefComplaint?: string;
            diagnosis: string;
            images?: string;
            nextVisitDate?: string | null;
            physicalExam?: string;
            prescription?: string;
            treatment?: string;
        };
        MedicalRecordVo: {
            advice?: string;
            appointmentId: number;
            chiefComplaint?: string;
            createTime?: string;
            departmentId: number;
            departmentName?: string;
            diagnosis: string;
            doctorId: number;
            doctorName?: string;
            doctorTitle?: string;
            id: number;
            images?: string;
            nextVisitDate?: string;
            petAvatar?: string;
            petBreed?: string;
            petId: number;
            petName?: string;
            petSpecies?: string;
            physicalExam?: string;
            prescription?: string;
            recordNo: string;
            treatment?: string;
            userId: number;
            visitDate: string;
        };
        MessageHiddenForm: {
            hidden: number;
            reason?: string;
        };
        MessageVisibilityFrame: {
            hidden: number;
            message?: components["schemas"]["ConsultMessageVo"];
            messageId: number;
            sessionId: number;
            type: "MESSAGE_VISIBILITY";
        };
        ModerationFrame: {
            moderateStatus: components["schemas"]["ConsultModerationStatus"];
            sessionId: number;
            type: "MODERATION";
        };
        MsgFrame: {
            message: components["schemas"]["ConsultMessageVo"];
            type: "MSG";
        };
        NamedCountVo: {
            cnt: number;
            name: string;
        };
        NoticeForm: {
            content?: string;
            cover?: string;
            status?: components["schemas"]["NoticeStatus"];
            summary?: string;
            title: string;
            topFlag?: number;
            type?: components["schemas"]["NoticeType"];
        };
        NoticeStatus: 0 | 1 | 2;
        NoticeStatusUpdateForm: {
            status: components["schemas"]["NoticeStatus"];
        };
        NoticeType: 1 | 2 | 3;
        NoticeVo: {
            content?: string;
            cover?: string;
            createTime?: string;
            id: number;
            publishBy?: number;
            publishTime?: string;
            status?: components["schemas"]["NoticeStatus"];
            summary?: string;
            title: string;
            topFlag?: number;
            type?: components["schemas"]["NoticeType"];
            viewCount?: number;
        };
        OptionalResultAppointmentVo: {
            code: number;
            data?: components["schemas"]["AppointmentVo"];
            msg: string;
        };
        OptionalResultMedicalRecordVo: {
            code: number;
            data?: components["schemas"]["MedicalRecordVo"];
            msg: string;
        };
        OptionalResultReferralSummaryVo: {
            code: number;
            data?: components["schemas"]["ReferralSummaryVo"];
            msg: string;
        };
        PageResultAppointmentVo: {
            current: number;
            pages: number;
            records: components["schemas"]["AppointmentVo"][];
            size: number;
            total: number;
        };
        PageResultConsultMessageVo: {
            current: number;
            pages: number;
            records: components["schemas"]["ConsultMessageVo"][];
            size: number;
            total: number;
        };
        PageResultConsultSessionVo: {
            current: number;
            pages: number;
            records: components["schemas"]["ConsultSessionVo"][];
            size: number;
            total: number;
        };
        PageResultDepartmentVo: {
            current: number;
            pages: number;
            records: components["schemas"]["DepartmentVo"][];
            size: number;
            total: number;
        };
        PageResultDoctorVo: {
            current: number;
            pages: number;
            records: components["schemas"]["DoctorVo"][];
            size: number;
            total: number;
        };
        PageResultMedicalRecordVo: {
            current: number;
            pages: number;
            records: components["schemas"]["MedicalRecordVo"][];
            size: number;
            total: number;
        };
        PageResultNoticeVo: {
            current: number;
            pages: number;
            records: components["schemas"]["NoticeVo"][];
            size: number;
            total: number;
        };
        PageResultPetVo: {
            current: number;
            pages: number;
            records: components["schemas"]["PetVo"][];
            size: number;
            total: number;
        };
        PageResultRefundEntryVo: {
            current: number;
            pages: number;
            records: components["schemas"]["RefundEntryVo"][];
            size: number;
            total: number;
        };
        PageResultReviewVo: {
            current: number;
            pages: number;
            records: components["schemas"]["ReviewVo"][];
            size: number;
            total: number;
        };
        PageResultScheduleVo: {
            current: number;
            pages: number;
            records: components["schemas"]["ScheduleVo"][];
            size: number;
            total: number;
        };
        PageResultUserVo: {
            current: number;
            pages: number;
            records: components["schemas"]["UserVo"][];
            size: number;
            total: number;
        };
        PageResultVisitFollowUpVo: {
            current: number;
            pages: number;
            records: components["schemas"]["VisitFollowUpVo"][];
            size: number;
            total: number;
        };
        PayStatus: 0 | 1 | 2;
        PaymentForm: {
            appointmentId: number;
            channel: string;
        };
        PaymentVo: {
            amount: number;
            appointmentId: number;
            channel: string;
            checkoutUrl?: string;
            expiresAt: string;
            payNo: string;
            refundStatus?: string;
            status: string;
        };
        PeriodTemplate: {
            endTime: string;
            period: components["schemas"]["SchedulePeriod"];
            startTime: string;
            totalNum: number;
        };
        PetForm: {
            ageMonth?: number | null;
            allergy?: string;
            avatar?: string;
            birthday?: string | null;
            breed?: string;
            color?: string;
            dewormFlag?: number;
            gender?: number;
            isNeutered?: number;
            medicalHistory?: string;
            name: string;
            remark?: string;
            species: string;
            vaccineStatus?: number;
            weight?: number | null;
        };
        PetVo: {
            ageMonth?: number;
            allergy?: string;
            avatar?: string;
            birthday?: string;
            breed?: string;
            color?: string;
            createTime?: string;
            dewormFlag?: number;
            gender?: number;
            id: number;
            isNeutered?: number;
            medicalHistory?: string;
            name: string;
            remark?: string;
            species: string;
            userId: number;
            userNickname?: string;
            userPhone?: string;
            vaccineStatus?: number;
            weight?: number;
        };
        PingFrame: {
            type: "PING";
        };
        PongFrame: {
            type: "PONG";
        };
        PresenceFrame: {
            doctorOnline: boolean;
            sessionId: number;
            type: "PRESENCE";
        };
        Presign: {
            clinicId?: number;
            contentType: string;
            purpose: string;
            sha256: string;
            size: number;
        };
        PresignedUploadVo: {
            expiresIn: number;
            id: string;
            url: string;
        };
        ReadFrame: {
            sessionId: number;
            type: "READ";
        };
        ReadReceiptFrame: {
            readMessageIds: number[];
            role: components["schemas"]["ConsultSenderRole"];
            sessionId: number;
            type: "READ";
        };
        ReadyFrame: {
            name: string;
            type: "READY";
        };
        ReferralSummaryVo: {
            expiresAt: string;
            serviceName: string;
            summary: string;
        };
        RefundEntryVo: {
            amount: number;
            appointmentId: number;
            channel: string;
            completedAt?: string;
            orderNo: string;
            paidAt: string;
            payNo: string;
            reason: string;
            refundNo: string;
            status: string;
        };
        Register: {
            email?: string;
            gender?: number;
            nickname: string;
            password: string;
            phone: string;
            username: string;
        };
        ReplyForm: {
            reply: string;
        };
        ResultAdminDoctorDetailVo: {
            code: number;
            data: components["schemas"]["AdminDoctorDetailVo"];
            msg: string;
        };
        ResultAdminProfileVo: {
            code: number;
            data: components["schemas"]["AdminProfileVo"];
            msg: string;
        };
        ResultAppointmentVo: {
            code: number;
            data: components["schemas"]["AppointmentVo"];
            msg: string;
        };
        ResultClinicCancellationVo: {
            code: number;
            data: components["schemas"]["ClinicCancellationVo"];
            msg: string;
        };
        ResultClinicalPetVo: {
            code: number;
            data: components["schemas"]["ClinicalPetVo"];
            msg: string;
        };
        ResultConsultSessionVo: {
            code: number;
            data: components["schemas"]["ConsultSessionVo"];
            msg: string;
        };
        ResultDashboardVo: {
            code: number;
            data: components["schemas"]["DashboardVo"];
            msg: string;
        };
        ResultDepartmentVo: {
            code: number;
            data: components["schemas"]["DepartmentVo"];
            msg: string;
        };
        ResultDoctorVo: {
            code: number;
            data: components["schemas"]["DoctorVo"];
            msg: string;
        };
        ResultHomeVo: {
            code: number;
            data: components["schemas"]["HomeVo"];
            msg: string;
        };
        ResultListClinic: {
            code: number;
            data: components["schemas"]["Clinic"][];
            msg: string;
        };
        ResultListDepartmentVo: {
            code: number;
            data: components["schemas"]["DepartmentVo"][];
            msg: string;
        };
        ResultListGrant: {
            code: number;
            data: components["schemas"]["Grant"][];
            msg: string;
        };
        ResultListItem: {
            code: number;
            data: components["schemas"]["Item"][];
            msg: string;
        };
        ResultListPetVo: {
            code: number;
            data: components["schemas"]["PetVo"][];
            msg: string;
        };
        ResultListScheduleVo: {
            code: number;
            data: components["schemas"]["ScheduleVo"][];
            msg: string;
        };
        ResultLoginVo: {
            code: number;
            data: components["schemas"]["LoginVo"];
            msg: string;
        };
        ResultLong: {
            code: number;
            data: number;
            msg: string;
        };
        ResultMedicalRecordVo: {
            code: number;
            data: components["schemas"]["MedicalRecordVo"];
            msg: string;
        };
        ResultNoticeVo: {
            code: number;
            data: components["schemas"]["NoticeVo"];
            msg: string;
        };
        ResultPageResultAppointmentVo: {
            code: number;
            data: components["schemas"]["PageResultAppointmentVo"];
            msg: string;
        };
        ResultPageResultConsultMessageVo: {
            code: number;
            data: components["schemas"]["PageResultConsultMessageVo"];
            msg: string;
        };
        ResultPageResultConsultSessionVo: {
            code: number;
            data: components["schemas"]["PageResultConsultSessionVo"];
            msg: string;
        };
        ResultPageResultDepartmentVo: {
            code: number;
            data: components["schemas"]["PageResultDepartmentVo"];
            msg: string;
        };
        ResultPageResultDoctorVo: {
            code: number;
            data: components["schemas"]["PageResultDoctorVo"];
            msg: string;
        };
        ResultPageResultMedicalRecordVo: {
            code: number;
            data: components["schemas"]["PageResultMedicalRecordVo"];
            msg: string;
        };
        ResultPageResultNoticeVo: {
            code: number;
            data: components["schemas"]["PageResultNoticeVo"];
            msg: string;
        };
        ResultPageResultPetVo: {
            code: number;
            data: components["schemas"]["PageResultPetVo"];
            msg: string;
        };
        ResultPageResultRefundEntryVo: {
            code: number;
            data: components["schemas"]["PageResultRefundEntryVo"];
            msg: string;
        };
        ResultPageResultReviewVo: {
            code: number;
            data: components["schemas"]["PageResultReviewVo"];
            msg: string;
        };
        ResultPageResultScheduleVo: {
            code: number;
            data: components["schemas"]["PageResultScheduleVo"];
            msg: string;
        };
        ResultPageResultUserVo: {
            code: number;
            data: components["schemas"]["PageResultUserVo"];
            msg: string;
        };
        ResultPageResultVisitFollowUpVo: {
            code: number;
            data: components["schemas"]["PageResultVisitFollowUpVo"];
            msg: string;
        };
        ResultPaymentVo: {
            code: number;
            data: components["schemas"]["PaymentVo"];
            msg: string;
        };
        ResultPetVo: {
            code: number;
            data: components["schemas"]["PetVo"];
            msg: string;
        };
        ResultPresignedUploadVo: {
            code: number;
            data: components["schemas"]["PresignedUploadVo"];
            msg: string;
        };
        ResultReviewVo: {
            code: number;
            data: components["schemas"]["ReviewVo"];
            msg: string;
        };
        ResultScheduleBatchSummaryVo: {
            code: number;
            data: components["schemas"]["ScheduleBatchSummaryVo"];
            msg: string;
        };
        ResultScheduleVo: {
            code: number;
            data: components["schemas"]["ScheduleVo"];
            msg: string;
        };
        ResultUploadVo: {
            code: number;
            data: components["schemas"]["UploadVo"];
            msg: string;
        };
        ResultUserDetailVo: {
            code: number;
            data: components["schemas"]["UserDetailVo"];
            msg: string;
        };
        ResultUserVo: {
            code: number;
            data: components["schemas"]["UserVo"];
            msg: string;
        };
        ReviewForm: {
            appointmentId: number;
            attitudeScore?: number;
            content?: string;
            effectScore?: number;
            images?: string;
            isAnonymous?: number;
            rating: number;
        };
        ReviewVo: {
            appointmentDate?: string;
            appointmentId: number;
            attitudeScore?: number;
            content?: string;
            createTime?: string;
            departmentId: number;
            doctorId: number;
            doctorName?: string;
            doctorTitle?: string;
            effectScore?: number;
            id: number;
            images?: string;
            isAnonymous?: number;
            orderNo?: string;
            petName?: string;
            petSpecies?: string;
            rating?: number;
            reply?: string;
            replyTime?: string;
            status?: components["schemas"]["EnableStatus"];
            userAvatar?: string;
            userNickname?: string;
        };
        ScheduleBatchForm: {
            doctorId: number;
            endDate: string;
            overrideTotalNum?: number;
            periods: components["schemas"]["PeriodTemplate"][];
            startDate: string;
            weekDays: number[];
        };
        ScheduleBatchSummaryVo: {
            created: number;
            skipped: number;
        };
        ScheduleEditForm: {
            bookingCutoff?: string;
            checkinDeadline?: string;
            checkinOpenAt?: string;
            doctorId: number;
            endTime: string;
            expectedTotalNum?: number;
            period: components["schemas"]["SchedulePeriod"];
            startTime: string;
            totalNum: number;
            workDate: string;
        };
        ScheduleForm: {
            bookingCutoff?: string;
            checkinDeadline?: string;
            checkinOpenAt?: string;
            doctorId: number;
            endTime: string;
            period: components["schemas"]["SchedulePeriod"];
            startTime: string;
            status?: components["schemas"]["EnableStatus"];
            totalNum: number;
            workDate: string;
        };
        SchedulePeriod: 1 | 2 | 3;
        ScheduleVo: {
            bookingCutoff?: string;
            checkinDeadline?: string;
            checkinOpenAt?: string;
            clinicAddress?: string;
            clinicCancelledAt?: string;
            clinicId?: number;
            conditionVersion?: string;
            consultationFee?: number;
            createTime?: string;
            departmentId?: number;
            departmentName?: string;
            doctorAvailable?: boolean;
            doctorAvatar?: string;
            doctorId: number;
            doctorName?: string;
            doctorTitle?: string;
            endTime: string;
            id: number;
            lastQueueNo?: number;
            period: components["schemas"]["SchedulePeriod"];
            refNum?: number;
            remainNum?: number;
            serverTime: string;
            startTime: string;
            status?: components["schemas"]["EnableStatus"];
            totalNum?: number;
            workDate: string;
        };
        Services: {
            itemIds: number[];
        };
        SessionFrame: {
            message?: components["schemas"]["ConsultMessageVo"];
            sessionId: number;
            status: components["schemas"]["ConsultSessionStatus"];
            summary?: string;
            type: "SESSION";
        };
        StatusCountVo: {
            cnt: number;
            status: components["schemas"]["AppointmentStatus"];
        };
        SubscribeFrame: {
            sessionId: number;
            type: "SUBSCRIBE";
        };
        TokenType: "CLIENT" | "ADMIN";
        UpdateProfile: {
            address?: string;
            avatar?: string;
            city?: string;
            email?: string;
            gender?: number;
            nickname?: string;
            phone?: string;
        };
        UploadVo: {
            url: string;
        };
        UserDetailVo: {
            appointments: components["schemas"]["AppointmentVo"][];
            pets: components["schemas"]["PetVo"][];
            user: components["schemas"]["UserVo"];
        };
        UserRole: "USER" | "ADMIN" | "DOCTOR";
        UserVo: {
            address?: string;
            avatar?: string;
            birthday?: string;
            city?: string;
            createTime?: string;
            email?: string;
            gender?: number;
            id: number;
            lastLoginTime?: string;
            nickname?: string;
            phone?: string;
            remark?: string;
            status?: components["schemas"]["EnableStatus"];
            username: string;
        };
        VisitFollowUpVo: {
            actor?: string;
            appointmentId: number;
            checkedIn: boolean;
            contactRecorded?: boolean;
            doctorName: string;
            note?: string;
            orderNo: string;
            scheduleId?: number;
            status: number;
            updatedAt?: string;
            visitDate: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    visitFollowUps: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                history?: boolean;
                doctorId?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultVisitFollowUpVo"];
                };
            };
        };
    };
    adminAppointmentPage: {
        parameters: {
            query?: {
                keyword?: string | null;
                doctorId?: number | null;
                userId?: number | null;
                status?: components["schemas"]["AppointmentStatus"];
                payStatus?: components["schemas"]["PayStatus"];
                start?: string | null;
                end?: string | null;
                day?: string | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultAppointmentVo"];
                };
            };
        };
    };
    refundEntries: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                history?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultRefundEntryVo"];
                };
            };
        };
    };
    adminAppointmentDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAppointmentVo"];
                };
            };
        };
    };
    adminAppointmentAccept: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminAppointmentCancel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["CancelForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminAppointmentCheckIn: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminAppointmentFinish: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    recordVisitFollowUp: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FollowUpForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    recheckRefund: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
                number: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminAuthLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Login"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultLoginVo"];
                };
            };
        };
    };
    adminAuthChangePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePassword"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminAuthProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAdminProfileVo"];
                };
            };
        };
    };
    adminClinicServices: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Services"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminConsultHideMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                msgId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MessageHiddenForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminConsultPage: {
        parameters: {
            query?: {
                moderateStatus?: components["schemas"]["ConsultModerationStatus"];
                status?: components["schemas"]["ConsultSessionStatus"];
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultConsultSessionVo"];
                };
            };
        };
    };
    adminConsultReferralSummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                appointmentId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionalResultReferralSummaryVo"];
                };
            };
        };
    };
    adminConsultSessions: {
        parameters: {
            query?: {
                status?: components["schemas"]["ConsultSessionStatus"];
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultConsultSessionVo"];
                };
            };
        };
    };
    adminConsultDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultConsultSessionVo"];
                };
            };
        };
    };
    adminConsultUnread: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultLong"];
                };
            };
        };
    };
    adminConsultAccept: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminConsultClose: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ConsultCloseForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminConsultMessages: {
        parameters: {
            query?: {
                beforeId?: number | null;
                afterId?: number | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultConsultMessageVo"];
                };
            };
        };
    };
    adminConsultModerate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConsultModerateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDepartmentCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DepartmentForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultDepartmentVo"];
                };
            };
        };
    };
    adminDepartmentList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultListDepartmentVo"];
                };
            };
        };
    };
    adminDepartmentPage: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                keyword?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultDepartmentVo"];
                };
            };
        };
    };
    adminDepartmentUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DepartmentForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDepartmentRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDepartmentChangeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EnableStatusUpdateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDoctorCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DoctorForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultDoctorVo"];
                };
            };
        };
    };
    adminDoctorPage: {
        parameters: {
            query?: {
                status?: components["schemas"]["EnableStatus"];
                departmentId?: number | null;
                clinicId?: number | null;
                serviceItemId?: number | null;
                date?: string | null;
                period?: number | null;
                serviceMode?: string | null;
                clinicOrder?: number[] | null;
                keyword?: string | null;
                sort?: string | null;
                onlineOnly?: boolean | null;
                hasSlots?: boolean | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultDoctorVo"];
                };
            };
        };
    };
    adminDoctorDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAdminDoctorDetailVo"];
                };
            };
        };
    };
    adminDoctorUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DoctorForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDoctorRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDoctorRefreshStats: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminDoctorChangeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EnableStatusUpdateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminNoticeCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoticeForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultNoticeVo"];
                };
            };
        };
    };
    adminNoticePage: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                status?: components["schemas"]["NoticeStatus"];
                type?: components["schemas"]["NoticeType"];
                keyword?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultNoticeVo"];
                };
            };
        };
    };
    adminNoticeDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultNoticeVo"];
                };
            };
        };
    };
    adminNoticeUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoticeForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminNoticeRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminNoticeChangeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoticeStatusUpdateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminPetPage: {
        parameters: {
            query?: {
                keyword?: string | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultPetVo"];
                };
            };
        };
    };
    adminPetUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PetForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminPetRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminPetClinical: {
        parameters: {
            query?: {
                appointmentId?: number | null;
                sessionId?: number | null;
            };
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultClinicalPetVo"];
                };
            };
        };
    };
    adminRecordOfAppointment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                appointmentId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionalResultMedicalRecordVo"];
                };
            };
        };
    };
    adminRecordSave: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                appointmentId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MedicalRecordForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultMedicalRecordVo"];
                };
            };
        };
    };
    adminRecordPage: {
        parameters: {
            query?: {
                doctorId?: number | null;
                petId?: number | null;
                keyword?: string | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultMedicalRecordVo"];
                };
            };
        };
    };
    adminPetRecordHistory: {
        parameters: {
            query?: {
                appointmentId?: number | null;
                sessionId?: number | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path: {
                petId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultMedicalRecordVo"];
                };
            };
        };
    };
    adminRecordDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultMedicalRecordVo"];
                };
            };
        };
    };
    adminReviewPage: {
        parameters: {
            query?: {
                doctorId?: number | null;
                status?: components["schemas"]["EnableStatus"];
                replied?: boolean | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultReviewVo"];
                };
            };
        };
    };
    adminReviewReply: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplyForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminReviewChangeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EnableStatusUpdateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminScheduleCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduleForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultScheduleVo"];
                };
            };
        };
    };
    adminScheduleBatch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduleBatchForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultScheduleBatchSummaryVo"];
                };
            };
        };
    };
    adminSchedulePage: {
        parameters: {
            query?: {
                doctorId?: number | null;
                start?: string | null;
                end?: string | null;
                status?: components["schemas"]["EnableStatus"];
                ascending?: boolean;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultScheduleVo"];
                };
            };
        };
    };
    adminScheduleUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduleEditForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminScheduleRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminScheduleCancelClinic: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultClinicCancellationVo"];
                };
            };
        };
    };
    adminScheduleResume: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminScheduleStop: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    adminStatsDashboard: {
        parameters: {
            query?: {
                days?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultDashboardVo"];
                };
            };
        };
    };
    adminUserPage: {
        parameters: {
            query?: {
                keyword?: string | null;
                status?: components["schemas"]["EnableStatus"];
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultUserVo"];
                };
            };
        };
    };
    adminUserDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultUserDetailVo"];
                };
            };
        };
    };
    adminUserChangeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EnableStatusUpdateForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientAppointmentCreate: {
        parameters: {
            query?: never;
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppointmentForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAppointmentVo"];
                };
            };
        };
    };
    clientAppointmentPage: {
        parameters: {
            query?: {
                status?: components["schemas"]["AppointmentStatus"];
                petId?: number | null;
                clinicChanges?: boolean;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultAppointmentVo"];
                };
            };
        };
    };
    clientAppointmentResolve: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionalResultAppointmentVo"];
                };
            };
        };
    };
    clientAppointmentDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAppointmentVo"];
                };
            };
        };
    };
    clientAppointmentCancel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["CancelForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientAppointmentPay: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultAppointmentVo"];
                };
            };
        };
    };
    clientAppointmentRecord: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionalResultMedicalRecordVo"];
                };
            };
        };
    };
    clientAuthLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Login"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultLoginVo"];
                };
            };
        };
    };
    clientAuthChangePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePassword"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientAuthProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultUserVo"];
                };
            };
        };
    };
    clientAuthUpdateProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProfile"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientAuthRegister: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Register"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultLoginVo"];
                };
            };
        };
    };
    clientClinics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultListClinic"];
                };
            };
        };
    };
    clientCatalogDepartments: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultListDepartmentVo"];
                };
            };
        };
    };
    clientCatalogDoctors: {
        parameters: {
            query?: {
                departmentId?: number | null;
                clinicId?: number | null;
                serviceItemId?: number | null;
                date?: string | null;
                period?: number | null;
                serviceMode?: string | null;
                clinicOrder?: number[] | null;
                keyword?: string | null;
                sort?: string | null;
                onlineOnly?: boolean | null;
                hasSlots?: boolean | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultDoctorVo"];
                };
            };
        };
    };
    clientCatalogDoctorDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultDoctorVo"];
                };
            };
        };
    };
    clientCatalogDoctorReviews: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultReviewVo"];
                };
            };
        };
    };
    clientCatalogDoctorSchedules: {
        parameters: {
            query?: {
                from?: string | null;
                days?: number | null;
            };
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultListScheduleVo"];
                };
            };
        };
    };
    clientCatalogHome: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultHomeVo"];
                };
            };
        };
    };
    clientCatalogNotices: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                type?: components["schemas"]["NoticeType"];
                keyword?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultNoticeVo"];
                };
            };
        };
    };
    clientCatalogNoticeDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultNoticeVo"];
                };
            };
        };
    };
    clientServices: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultListItem"];
                };
            };
        };
    };
    listClinicalGrants: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultListGrant"];
                };
            };
        };
    };
    revokeClinicalGrant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientConsultRevokeReferral: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientConsultSessions: {
        parameters: {
            query?: {
                status?: components["schemas"]["ConsultSessionStatus"];
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultConsultSessionVo"];
                };
            };
        };
    };
    clientConsultCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConsultForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultConsultSessionVo"];
                };
            };
        };
    };
    clientConsultDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultConsultSessionVo"];
                };
            };
        };
    };
    clientConsultUnread: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultLong"];
                };
            };
        };
    };
    clientConsultClose: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientConsultMessages: {
        parameters: {
            query?: {
                beforeId?: number | null;
                afterId?: number | null;
                pageNum?: number | null;
                pageSize?: number | null;
            };
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultConsultMessageVo"];
                };
            };
        };
    };
    clientPaymentStart: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PaymentForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultPaymentVo"];
                };
            };
        };
    };
    clientPaymentQuery: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                payNo: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultPaymentVo"];
                };
            };
        };
    };
    clientPetList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultListPetVo"];
                };
            };
        };
    };
    clientPetCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PetForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPetVo"];
                };
            };
        };
    };
    clientPetUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PetForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientPetRemove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResult"];
                };
            };
        };
    };
    clientRecordPage: {
        parameters: {
            query?: {
                pageNum?: number | null;
                pageSize?: number | null;
                petId?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPageResultMedicalRecordVo"];
                };
            };
        };
    };
    clientRecordDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultMedicalRecordVo"];
                };
            };
        };
    };
    clientReviewSubmit: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewForm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultReviewVo"];
                };
            };
        };
    };
    showcaseLogin: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                role: "USER" | "DOCTOR" | "RECEPTION" | "ADMIN";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ResultLoginVo"];
                };
            };
        };
    };
    commonFileAccess: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultUploadVo"];
                };
            };
        };
    };
    commonUploadUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                "multipart/form-data": {
                    file: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultUploadVo"];
                };
            };
        };
    };
    commonFileConfirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Confirm"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultUploadVo"];
                };
            };
        };
    };
    commonFilePresign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Presign"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResultPresignedUploadVo"];
                };
            };
        };
    };
    paymentCallback: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/plain": string;
                };
            };
        };
    };
}
