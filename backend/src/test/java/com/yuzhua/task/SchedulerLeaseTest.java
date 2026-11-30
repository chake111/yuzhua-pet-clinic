package com.yuzhua.task;

import com.yuzhua.mapper.SchedulerLeaseMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;

import java.net.InetAddress;
import java.net.UnknownHostException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerLeaseTest {

    @Test
    void tryAcquireCoversInsertTakeOverAndContention() {
        SchedulerLeaseMapper mapper = mock(SchedulerLeaseMapper.class);
        SchedulerLease lease = new SchedulerLease(mapper);

        when(mapper.insertIfAbsent(eq("sweep"), anyString(), eq(300L))).thenReturn(1);
        assertThat(lease.tryAcquire("sweep", 300L)).isTrue();
        verify(mapper, never()).takeOverExpired(anyString(), anyString(), anyLong());

        when(mapper.insertIfAbsent(eq("sweep"), anyString(), eq(300L))).thenReturn(0);
        when(mapper.takeOverExpired(eq("sweep"), anyString(), eq(300L))).thenReturn(1, 0);
        assertThat(lease.tryAcquire("sweep", 300L)).isTrue();
        assertThat(lease.tryAcquire("sweep", 300L)).isFalse();
    }

    @Test
    void releasePassesSameHolderUsedDuringAcquire() {
        SchedulerLeaseMapper mapper = mock(SchedulerLeaseMapper.class);
        SchedulerLease lease = new SchedulerLease(mapper);

        when(mapper.insertIfAbsent(eq("sweep"), anyString(), eq(60L))).thenReturn(1);
        when(mapper.release(eq("sweep"), anyString())).thenReturn(1, 0);

        assertThat(lease.tryAcquire("sweep", 60L)).isTrue();
        lease.release("sweep");
        lease.release("sweep");

        ArgumentCaptor<String> acquiredHolder = ArgumentCaptor.captor();
        verify(mapper).insertIfAbsent(eq("sweep"), acquiredHolder.capture(), eq(60L));
        ArgumentCaptor<String> releasedHolder = ArgumentCaptor.captor();
        verify(mapper, org.mockito.Mockito.times(2)).release(eq("sweep"), releasedHolder.capture());
        assertThat(acquiredHolder.getValue()).isNotBlank();
        assertThat(releasedHolder.getAllValues()).containsOnly(acquiredHolder.getValue());
    }

    @Test
    void buildHolderTruncatesLongHostFromHeadAndFallsBackOnUnknownHost() throws Exception {
        SchedulerLeaseMapper mapper = mock(SchedulerLeaseMapper.class);
        InetAddress longHost = mock(InetAddress.class);
        when(longHost.getHostName()).thenReturn("h".repeat(200));

        SchedulerLease longLease;
        try (MockedStatic<InetAddress> inet = mockStatic(InetAddress.class)) {
            inet.when(InetAddress::getLocalHost).thenReturn(longHost);
            longLease = new SchedulerLease(mapper);
        }
        when(mapper.insertIfAbsent(eq("job"), anyString(), eq(10L))).thenReturn(1);
        assertThat(longLease.tryAcquire("job", 10L)).isTrue();
        ArgumentCaptor<String> longHolder = ArgumentCaptor.captor();
        verify(mapper).insertIfAbsent(eq("job"), longHolder.capture(), eq(10L));
        String expectedSuffix = "/" + ProcessHandle.current().pid() + "/";
        assertThat(longHolder.getValue()).hasSize(128);
        assertThat(longHolder.getValue()).contains(expectedSuffix);

        SchedulerLease unknownLease;
        try (MockedStatic<InetAddress> inet = mockStatic(InetAddress.class)) {
            inet.when(InetAddress::getLocalHost).thenThrow(new UnknownHostException("no dns"));
            unknownLease = new SchedulerLease(mapper);
        }
        when(mapper.insertIfAbsent(eq("job2"), anyString(), eq(10L))).thenReturn(1);
        assertThat(unknownLease.tryAcquire("job2", 10L)).isTrue();
        ArgumentCaptor<String> unknownHolder = ArgumentCaptor.captor();
        verify(mapper).insertIfAbsent(eq("job2"), unknownHolder.capture(), eq(10L));
        assertThat(unknownHolder.getValue()).startsWith("unknown" + expectedSuffix);
    }
}
