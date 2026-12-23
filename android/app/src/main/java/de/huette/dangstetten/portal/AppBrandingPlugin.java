package de.huette.dangstetten.portal;

import android.content.ComponentName;
import android.content.pm.PackageManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppBranding")
public class AppBrandingPlugin extends Plugin {
    private static final String[] ICON_DESIGNS = {
        "cabin", "outline", "mountain", "alpine", "lantern", "pine", "sunrise",
        "badge", "trail", "campfire", "lake", "starlight", "wildflower", "ridge",
        "hearth", "compass", "fern", "summit", "stream", "moon", "acorn", "waypoint", "sprout"
    };
    private static final String[] ICON_COMPONENTS = {
        "de.huette.dangstetten.portal.LauncherCabin",
        "de.huette.dangstetten.portal.LauncherOutline",
        "de.huette.dangstetten.portal.LauncherMountain",
        "de.huette.dangstetten.portal.LauncherAlpine",
        "de.huette.dangstetten.portal.LauncherLantern",
        "de.huette.dangstetten.portal.LauncherPine",
        "de.huette.dangstetten.portal.LauncherSunrise",
        "de.huette.dangstetten.portal.LauncherBadge",
        "de.huette.dangstetten.portal.LauncherTrail",
        "de.huette.dangstetten.portal.LauncherCampfire",
        "de.huette.dangstetten.portal.LauncherLake",
        "de.huette.dangstetten.portal.LauncherStarlight",
        "de.huette.dangstetten.portal.LauncherWildflower",
        "de.huette.dangstetten.portal.LauncherRidge",
        "de.huette.dangstetten.portal.LauncherHearth",
        "de.huette.dangstetten.portal.LauncherCompass",
        "de.huette.dangstetten.portal.LauncherFern",
        "de.huette.dangstetten.portal.LauncherSummit",
        "de.huette.dangstetten.portal.LauncherStream",
        "de.huette.dangstetten.portal.LauncherMoon",
        "de.huette.dangstetten.portal.LauncherAcorn",
        "de.huette.dangstetten.portal.LauncherWaypoint",
        "de.huette.dangstetten.portal.LauncherSprout"
    };

    @PluginMethod
    public void setIcon(PluginCall call) {
        String design = call.getString("design", "cabin");
        int selectedIndex = getSelectedIndex(design);
        if (selectedIndex < 0) {
            call.reject("Unbekanntes Hüttenmotiv.");
            return;
        }

        PackageManager packageManager = getContext().getPackageManager();
        try {
            packageManager.setComponentEnabledSetting(
                component(ICON_COMPONENTS[selectedIndex]),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );
            for (int index = 0; index < ICON_COMPONENTS.length; index++) {
                if (index == selectedIndex) continue;
                packageManager.setComponentEnabledSetting(
                    component(ICON_COMPONENTS[index]),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                );
            }
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Das Android-App-Symbol konnte nicht geändert werden.", error);
        }
    }

    private int getSelectedIndex(String design) {
        for (int index = 0; index < ICON_DESIGNS.length; index++) {
            if (ICON_DESIGNS[index].equals(design)) return index;
        }
        return -1;
    }

    private ComponentName component(String className) {
        return new ComponentName(getContext().getPackageName(), className);
    }
}