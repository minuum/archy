package com.ein.archy;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;

public class MediaPlaybackService extends Service {
    public static final String ACTION_UPDATE = "com.ein.archy.SERVICE_UPDATE";
    public static final String ACTION_PREV = "com.ein.archy.ACTION_PREV";
    public static final String ACTION_TOGGLE = "com.ein.archy.ACTION_TOGGLE";
    public static final String ACTION_NEXT = "com.ein.archy.ACTION_NEXT";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";

    private static final String CHANNEL_ID = "archy_playback";
    private static final int NOTIF_ID = 7701;

    public interface ActionListener {
        void onMediaAction(String action);
    }

    private static ActionListener actionListener;

    public static void setActionListener(ActionListener listener) {
        actionListener = listener;
    }

    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private Bitmap artBitmap;

    private String title = "archy";
    private String artist = "EIN";
    private boolean playing = false;
    private long durationMs = 180000L;
    private long positionMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "archy 음악 재생",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            notificationManager.createNotificationChannel(ch);
        }

        artBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        mediaSession = new MediaSession(this, "ArchyMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                emit("play");
            }

            @Override
            public void onPause() {
                emit("pause");
            }

            @Override
            public void onSkipToNext() {
                emit("next");
            }

            @Override
            public void onSkipToPrevious() {
                emit("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                emit("seek:" + (pos / 1000.0));
            }
        });
        mediaSession.setActive(true);
    }

    private void emit(String action) {
        if (actionListener != null) {
            actionListener.onMediaAction(action);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String act = intent.getAction();
            if (ACTION_PREV.equals(act)) {
                emit("prev");
            } else if (ACTION_TOGGLE.equals(act)) {
                emit("toggle");
            } else if (ACTION_NEXT.equals(act)) {
                emit("next");
            } else if (ACTION_UPDATE.equals(act)) {
                String t = intent.getStringExtra(EXTRA_TITLE);
                String a = intent.getStringExtra(EXTRA_ARTIST);
                if (t != null && !t.isEmpty()) title = t;
                if (a != null && !a.isEmpty()) artist = a;
                playing = intent.getBooleanExtra(EXTRA_PLAYING, false);
                durationMs = Math.max(1000L, intent.getLongExtra(EXTRA_DURATION_MS, 180000L));
                positionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
            }
        }
        updateSessionAndForeground();
        return START_STICKY;
    }

    private void updateSessionAndForeground() {
        if (mediaSession == null) return;

        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO;

        PlaybackState state = new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                        playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        positionMs,
                        playing ? 1.0f : 0.0f
                )
                .build();
        mediaSession.setPlaybackState(state);

        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
        if (artBitmap != null) {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artBitmap);
        }
        mediaSession.setMetadata(metaBuilder.build());

        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, 0, new Intent(this, MainActivity.class), pFlags
        );
        PendingIntent prevIntent = PendingIntent.getService(
                this, 1, new Intent(this, MediaPlaybackService.class).setAction(ACTION_PREV), pFlags
        );
        PendingIntent toggleIntent = PendingIntent.getService(
                this, 2, new Intent(this, MediaPlaybackService.class).setAction(ACTION_TOGGLE), pFlags
        );
        PendingIntent nextIntent = PendingIntent.getService(
                this, 3, new Intent(this, MediaPlaybackService.class).setAction(ACTION_NEXT), pFlags
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        builder.setSmallIcon(R.mipmap.ic_launcher)
                .setLargeIcon(artBitmap)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(contentIntent)
                .setOngoing(playing)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_previous, "이전곡", prevIntent
                ).build())
                .addAction(new Notification.Action.Builder(
                        playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        playing ? "일시정지" : "재생",
                        toggleIntent
                ).build())
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_next, "다음곡", nextIntent
                ).build())
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        Notification notif = builder.build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIF_ID,
                        notif,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Exception e) {
            if (notificationManager != null) {
                try {
                    notificationManager.notify(NOTIF_ID, notif);
                } catch (SecurityException ignored) {
                }
            }
        }
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
