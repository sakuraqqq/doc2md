package io.github.sakuraqqq.doc2md;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.util.Log;

import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // AndroidX 要求在 super.onCreate 前安装启动屏，随后由 postSplashScreenTheme 切回应用主题。
    // 父类创建视图前启用 EdgeToEdge，便于 SystemBars 将系统栏边距传给 WebView。
    // 在桥初始化前注册 Doc2mdNativePlugin，供网页调用。
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 切换深浅色时检查日志，onCreate 应只出现一次。
        Log.i("Doc2mdShell", "onCreate savedInstanceState=" + (savedInstanceState == null ? "null" : "non-null"));
        AppLanguage.initialize(this);
        SplashScreen.installSplashScreen(this);
        EdgeToEdge.enable(this);
        registerPlugin(Doc2mdNativePlugin.class);
        // BridgeActivity.load 会在桥就绪时转发启动 Intent。恢复任务时不能重放已消费的分享。
        Intent launch = getIntent();
        if (ShareIntent.isIncoming(launch, getContentResolver()) && (savedInstanceState != null
                || (launch.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0)) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        super.onCreate(savedInstanceState);
    }

    private boolean forwarded;

    @Override
    protected void onNewIntent(Intent intent) {
        // 同一 Intent 对象只转交一次。用户稍后重新分享同一 URI 会得到新的 Intent。
        if (forwarded && intent == getIntent() && ShareIntent.isIncoming(intent, getContentResolver())) return;
        forwarded = true;
        setIntent(intent);
        super.onNewIntent(intent);
    }

    // manifest 的 configChanges 包含 uiMode，切换深浅色时由这里通知网页，无需重建 Activity。
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        Log.i("Doc2mdShell", "onConfigurationChanged night=" + night);
        Doc2mdNativePlugin.publishSystemTheme();
    }
}
