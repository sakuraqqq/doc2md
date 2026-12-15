package io.github.sakuraqqq.doc2md;

import android.content.res.Configuration;
import android.os.Bundle;
import android.util.Log;

import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // 卡 008 / A7：注册后 Web 侧可直接访问 window.Capacitor.Plugins.Doc2mdNative。
    // 卡 057：启动屏要在 super.onCreate() 前安装，随后由 postSplashScreenTheme 切到 AppTheme（A4）。
    // EdgeToEdge 也要早于父类的 setContentView，SystemBars 再把系统栏边距注入 WebView 的 CSS（A5）。
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 卡 057 / A3：切换深浅色时检查日志，onCreate 应只出现一次。
        Log.i("Doc2mdShell", "onCreate savedInstanceState=" + (savedInstanceState == null ? "null" : "non-null"));
        SplashScreen.installSplashScreen(this);
        EdgeToEdge.enable(this);
        registerPlugin(Doc2mdNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    // 卡 057 / A3 取证：manifest 声明了 configChanges=...|uiMode ⇒ 系统切深浅色时这里应被调用、Activity 不重建。
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        Log.i("Doc2mdShell", "onConfigurationChanged night=" + night);
        Doc2mdNativePlugin.publishSystemTheme();
    }
}
