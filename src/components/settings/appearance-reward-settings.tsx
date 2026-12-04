"use client";

import { RewardSettings } from "@/components/settings/reward-settings";
import { UiStyleSetting } from "@/components/settings/ui-style-setting";
import { ThemeToggle } from "@/components/theme-toggle";
import { useLanguage } from "@/contexts/LanguageContext";

export function AppearanceRewardSettings() {
    const { t } = useLanguage();
    return (
        <section aria-labelledby="appearance-rewards-heading" className="space-y-4 rounded-lg border bg-muted/30 p-4">
            <h3 id="appearance-rewards-heading" className="font-semibold">{t.settings.general.appearanceAndRewards}</h3>
            <UiStyleSetting />
            <ThemeToggle showLabel className="whitespace-normal text-left" />
            <RewardSettings />
        </section>
    );
}
