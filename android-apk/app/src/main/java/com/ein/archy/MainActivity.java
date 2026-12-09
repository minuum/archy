package com.ein.archy;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String START_URL = "https://archy-0rxo.onrender.com/";
    private static final int FILE_CHOOSER_REQ = 1001;
    private static final int NOTIF_PERM_REQ = 1002;
    private static final String CHANNEL_ID = "archy_playback";
    private static final int NOTIF_ID = 7701;

    private static final String ACT_PREV = "com.ein.archy.ACTION_PREV";
    private static final String ACT_TOGGLE = "com.ein.archy.ACTION_TOGGLE";
    private static final String ACT_NEXT = "com.ein.archy.ACTION_NEXT";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private BroadcastReceiver mediaActionReceiver;

    private String currentTitle = "archy";
    private String currentArtist = "EIN";
    private boolean currentPlaying = false;

    @SuppressLint({"SetJavaScriptEnabled", "UnspecifiedRegisterReceiverFlag"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#121212"));
        getWindow().setNavigationBarColor(Color.parseColor("#000000"));

        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        NOTIF_PERM_REQ
                );
            }
        }

        setupMediaSessionAndNotification();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#121212"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new ArchyBridge(), "ArchyAndroidMedia");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && host.contains("archy-0rxo.onrender.com")) {
                    return false;
                }
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    private void setupMediaSessionAndNotification() {
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "archy 음악 재생",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            notificationManager.createNotificationChannel(ch);
        }

        mediaSession = new MediaSession(this, "ArchyMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                dispatchJsAction("play");
            }

            @Override
            public void onPause() {
                dispatchJsAction("pause");
            }

            @Override
            public void onSkipToNext() {
                dispatchJsAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchJsAction("prev");
            }
        });
        mediaSession.setActive(true);

        mediaActionReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String action = intent.getAction();
                if (ACT_PREV.equals(action)) {
                    dispatchJsAction("prev");
                } else if (ACT_TOGGLE.equals(action)) {
                    dispatchJsAction("toggle");
                } else if (ACT_NEXT.equals(action)) {
                    dispatchJsAction("next");
                }
            }
        };

        IntentFilter filter = new IntentFilter();
        filter.addAction(ACT_PREV);
        filter.addAction(ACT_TOGGLE);
        filter.addAction(ACT_NEXT);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(mediaActionReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(mediaActionReceiver, filter);
        }
    }

    private void dispatchJsAction(String action) {
        if (webView == null) return;
        runOnUiThread(() ->
                webView.evaluateJavascript(
                        "window.__archyMediaAction && window.__archyMediaAction('" + action + "');",
                        null
                )
        );
    }

    private void updateNotification() {
        if (mediaSession == null || notificationManager == null) return;

        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS;

        PlaybackState state = new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                        currentPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                        1.0f
                )
                .build();
        mediaSession.setPlaybackState(state);

        MediaMetadata meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
                .build();
        mediaSession.setMetadata(meta);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                new Intent(this, MainActivity.class),
                flags
        );
        PendingIntent prevIntent = PendingIntent.getBroadcast(
                this, 1, new Intent(ACT_PREV).setPackage(getPackageName()), flags
        );
        PendingIntent toggleIntent = PendingIntent.getBroadcast(
                this, 2, new Intent(ACT_TOGGLE).setPackage(getPackageName()), flags
        );
        PendingIntent nextIntent = PendingIntent.getBroadcast(
                this, 3, new Intent(ACT_NEXT).setPackage(getPackageName()), flags
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        builder.setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist)
                .setContentIntent(contentIntent)
                .setOngoing(currentPlaying)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_previous, "이전곡", prevIntent
                ).build())
                .addAction(new Notification.Action.Builder(
                        currentPlaying
                                ? android.R.drawable.ic_media_pause
                                : android.R.drawable.ic_media_play,
                        currentPlaying ? "일시정지" : "재생",
                        toggleIntent
                ).build())
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_next, "다음곡", nextIntent
                ).build())
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        try {
            notificationManager.notify(NOTIF_ID, builder.build());
        } catch (SecurityException ignored) {
        }
    }

    public class ArchyBridge {
        @JavascriptInterface
        public void updateState(String title, String artist, boolean playing) {
            currentTitle = (title != null && !title.isEmpty()) ? title : "archy";
            currentArtist = (artist != null && !artist.isEmpty()) ? artist : "EIN";
            currentPlaying = playing;
            runOnUiThread(MainActivity.this::updateNotification);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (mediaActionReceiver != null) {
            try {
                unregisterReceiver(mediaActionReceiver);
            } catch (Exception ignored) {
            }
        }
        if (mediaSession != null) {
            mediaSession.release();
        }
        super.onDestroy();
    }
}
