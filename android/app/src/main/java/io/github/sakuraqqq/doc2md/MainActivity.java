package io.github.sakuraqqq.doc2md;

import android.content.res.Configuration;
import android.os.Bundle;
import android.util.Log;

import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // 注册后 Web 侧可直接访问 window.Capacitor.Plugins.Doc2mdNative。
    // 启动屏要在 super.onCreate() 前安装，随后由 postSplashScreenTheme 切到 AppTheme。
    // EdgeToEdge 也要早于父类的 setContentView，SystemBars 再把系统栏边距注入 WebView 的 CSS。
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 切换深浅色时检查日志，onCreate 应只出现一次。
        Log.i("Doc2mdShell", "onCreate savedInstanceState=" + (savedInstanceState == null ? "null" : "non-null"));
        SplashScreen.installSplashScreen(this);
        EdgeToEdge.enable(this);
        registerPlugin(Doc2mdNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    // manifest 声明了 uiMode，系统切换深浅色时应走这里，不重建 Activity。
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        Log.i("Doc2mdShell", "onConfigurationChanged night=" + night);
        Doc2mdNativePlugin.publishSystemTheme();
    }
}
