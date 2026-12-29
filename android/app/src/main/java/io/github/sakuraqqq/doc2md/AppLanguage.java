package io.github.sakuraqqq.doc2md;

import android.app.LocaleManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;
import android.os.LocaleList;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.os.LocaleListCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.Locale;

final class AppLanguage {
    private static final String DEFAULT = "zh-CN";
    private static final String SYSTEM = "system";

    private static SharedPreferences storage(Context context) {
        return context.getSharedPreferences("language", Context.MODE_PRIVATE);
    }

    // An empty platform list means follow system after the first launch. Never replay
    // the default over a system choice, including after upgrading from Android 12.
    static void initialize(Context context) {
        SharedPreferences prefs = storage(context);
        String choice = prefs.getString("choice", DEFAULT);
        if (Build.VERSION.SDK_INT >= 33) {
            if (prefs.getBoolean("initialized", false)) return;
            LocaleManager manager = context.getSystemService(LocaleManager.class);
            if (manager.getApplicationLocales().isEmpty()) apply(context, choice);
            prefs.edit().remove("choice").putBoolean("initialized", true).apply();
        } else {
            AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tags(choice)));
        }
    }

    private static String tags(String choice) {
        return SYSTEM.equals(choice) ? "" : choice;
    }

    static void apply(Context context, String choice) {
        if (!DEFAULT.equals(choice) && !"en".equals(choice) && !SYSTEM.equals(choice)) {
            throw new IllegalArgumentException();
        }
        if (Build.VERSION.SDK_INT >= 33) {
            context.getSystemService(LocaleManager.class).setApplicationLocales(LocaleList.forLanguageTags(tags(choice)));
        } else {
            AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tags(choice)));
            storage(context).edit().putString("choice", choice).apply();
        }
    }

    private static String choice(Context context) {
        if (Build.VERSION.SDK_INT < 33) return storage(context).getString("choice", DEFAULT);
        LocaleList list = context.getSystemService(LocaleManager.class).getApplicationLocales();
        return list.isEmpty() ? SYSTEM : supported(list);
    }

    private static LocaleList system(Context context) {
        if (Build.VERSION.SDK_INT >= 33) return context.getSystemService(LocaleManager.class).getSystemLocales();
        return Resources.getSystem().getConfiguration().getLocales();
    }

    private static String supported(LocaleList list) {
        for (int i = 0; i < list.size(); i++) {
            String lang = list.get(i).getLanguage();
            if ("zh".equals(lang)) return DEFAULT;
            if ("en".equals(lang)) return "en";
        }
        return DEFAULT;
    }

    static JSObject snapshot(Context context) {
        JSArray languages = new JSArray();
        LocaleList list = system(context);
        for (int i = 0; i < list.size(); i++) languages.put(list.get(i).toLanguageTag());
        return new JSObject().put("choice", choice(context)).put("languages", languages);
    }

    // Android may prefer the secondary English resource over unqualified Chinese.
    static String text(Context context, int id) {
        String choice = choice(context);
        String tag = SYSTEM.equals(choice) ? supported(system(context)) : choice;
        Configuration cfg = new Configuration(context.getResources().getConfiguration());
        cfg.setLocale(Locale.forLanguageTag(tag));
        return context.createConfigurationContext(cfg).getString(id);
    }
}
