package com.isalvan.flowt;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Actualizaciones sin cable. En {@code R.string.update_url} hay un version.json
 * ({"versionCode": N}) y el APK. Android solo deja instalar encima si la firma es la misma.
 *
 * <ul>
 *   <li>Con el móvil en reposo se descarga e instala sola (Android 12 o posterior).</li>
 *   <li>Al abrir la app, si hay una versión nueva, se ofrece instalarla ya.</li>
 * </ul>
 *
 * Las compilaciones sin número (versionCode 1, las hechas a mano) no se actualizan.
 * Este archivo es igual en Aether, Zenith y Flowt salvo el paquete.
 */
public final class AutoUpdate {

    private static final int JOB_ID = 7301;
    private static final long EVERY_MS = 6L * 60 * 60 * 1000;

    /** Hay una pantalla de la app a la vista: entonces no se instala por detrás. */
    private static volatile boolean visible;
    private static volatile boolean busy;
    private static long offered;
    private static boolean askedPermission;

    private AutoUpdate() {}

    public static void onStart(Activity activity) {
        visible = true;
        if (installedVersion(activity) <= 1) return;
        schedule(activity);
        new Thread(() -> {
            try {
                long published = publishedVersion(activity);
                if (published > installedVersion(activity)) {
                    activity.runOnUiThread(() -> offer(activity, published));
                }
            } catch (Exception ignored) {
                // Sin red o sin versión publicada: se mirará la próxima vez.
            }
        }).start();
    }

    public static void onStop() {
        visible = false;
    }

    private static void offer(Activity activity, long version) {
        if (activity.isFinishing() || activity.isDestroyed() || !visible || busy) return;
        String app = activity.getApplicationInfo().loadLabel(activity.getPackageManager()).toString();
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            if (askedPermission) return;
            askedPermission = true;
            new AlertDialog.Builder(activity)
                    .setTitle("Hay una versión nueva")
                    .setMessage("Para actualizarse, " + app + " necesita permiso para instalar apps. Solo se pide una vez.")
                    .setPositiveButton("Dar permiso", (d, w) -> activity.startActivity(new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + activity.getPackageName()))))
                    .setNegativeButton("Ahora no", null)
                    .show();
            return;
        }
        if (offered == version) return;
        offered = version;
        new AlertDialog.Builder(activity)
                .setTitle("Hay una versión nueva")
                .setMessage(app + " se cerrará al actualizarse. Luego vuelve a abrirla.")
                .setPositiveButton("Actualizar", (d, w) -> {
                    Context context = activity.getApplicationContext();
                    Toast.makeText(context, "Descargando la actualización…", Toast.LENGTH_LONG).show();
                    new Thread(() -> {
                        try {
                            install(context, false);
                        } catch (Exception e) {
                            activity.runOnUiThread(() -> Toast.makeText(context,
                                    "No se ha podido actualizar. Inténtalo más tarde.", Toast.LENGTH_LONG).show());
                        }
                    }).start();
                })
                .setNegativeButton("Luego", null)
                .show();
    }

    private static void schedule(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        // Reprogramar en cada arranque reiniciaría la cuenta y podría no ejecutarse nunca.
        if (scheduler == null || scheduler.getPendingJob(JOB_ID) != null) return;
        scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, Job.class))
                .setPeriodic(EVERY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setRequiresDeviceIdle(true)
                .setPersisted(true)
                .build());
    }

    private static long installedVersion(Context context) {
        try {
            return PackageInfoCompat.getLongVersionCode(
                    context.getPackageManager().getPackageInfo(context.getPackageName(), 0));
        } catch (Exception e) {
            return 0;
        }
    }

    private static HttpURLConnection open(Context context, String file) throws IOException {
        HttpURLConnection connection =
                (HttpURLConnection) new URL(context.getString(R.string.update_url) + file).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(60000);
        connection.setUseCaches(false);
        if (connection.getResponseCode() != 200) {
            throw new IOException("HTTP " + connection.getResponseCode());
        }
        return connection;
    }

    private static long publishedVersion(Context context) throws Exception {
        try (InputStream in = open(context, "version.json").getInputStream()) {
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            copy(in, body);
            return new JSONObject(body.toString("UTF-8")).getLong("versionCode");
        }
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
    }

    /** Descarga el APK y se lo entrega a Android. Si se instala, este proceso muere. */
    private static synchronized void install(Context context, boolean onlyInBackground) throws IOException {
        busy = true;
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : installer.getMySessions()) {
            try {
                installer.abandonSession(old.getSessionId());
            } catch (Exception ignored) {
                // Ya no existe.
            }
        }
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        try {
            int id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = open(context, context.getString(R.string.update_apk)).getInputStream();
                        OutputStream out = session.openWrite("app.apk", 0, -1)) {
                    copy(in, out);
                    session.fsync(out);
                }
                if (onlyInBackground && visible) {
                    session.abandon();
                    return;
                }
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
                Intent result = new Intent(context, Result.class);
                session.commit(PendingIntent.getBroadcast(context, id, result, flags).getIntentSender());
            } catch (IOException | RuntimeException e) {
                installer.abandonSession(id);
                throw e;
            }
        } finally {
            busy = false;
        }
    }

    /** Instala por detrás cuando el móvil lleva un rato sin usarse. */
    public static final class Job extends JobService {
        @Override
        public boolean onStartJob(JobParameters job) {
            // Antes de Android 12 siempre hay que confirmar: se hace al abrir la app.
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                    || visible
                    || !getPackageManager().canRequestPackageInstalls()) {
                return false;
            }
            new Thread(() -> {
                try {
                    if (publishedVersion(this) > installedVersion(this)) install(this, true);
                } catch (Exception ignored) {
                    // Se reintenta en la siguiente vuelta.
                }
                jobFinished(job, false);
            }).start();
            return true;
        }

        @Override
        public boolean onStopJob(JobParameters job) {
            return false;
        }
    }

    /** Android contesta aquí: si pide confirmación, solo se enseña con la app a la vista. */
    public static final class Result extends BroadcastReceiver {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) return;
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null && visible) {
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
        }
    }
}
