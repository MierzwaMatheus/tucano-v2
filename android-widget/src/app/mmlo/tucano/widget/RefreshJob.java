package app.mmlo.tucano.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

public final class RefreshJob extends JobService {
    private static final int PERIODIC = 1;
    private static final int NOW = 2;
    private static final long INTERVAL_MS = 15 * 60_000L;

    static void schedulePeriodic(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(PERIODIC) != null) return;
        scheduler.schedule(job(context, PERIODIC).setPeriodic(INTERVAL_MS).setPersisted(true).build());
    }

    static void runNow(Context context) {
        context.getSystemService(JobScheduler.class)
                .schedule(job(context, NOW).setOverrideDeadline(0).build());
    }

    static void cancel(Context context) {
        context.getSystemService(JobScheduler.class).cancelAll();
    }

    private static JobInfo.Builder job(Context context, int id) {
        JobInfo.Builder job = new JobInfo.Builder(id, new ComponentName(context, RefreshJob.class));
        return id == PERIODIC ? job.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY) : job;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            Api.refresh(this);
            LimitsWidget.renderAll(this);
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
