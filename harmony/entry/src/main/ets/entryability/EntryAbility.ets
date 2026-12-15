import { AbilityConstant, bundleManager, Configuration, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { routeFormWant } from '../widget/FormRoute';
import { restoreAppearance } from '../features/profile/ProfilePreferences';

export default class EntryAbility extends UIAbility {
  private appearanceRestored: boolean = false;
  private appearanceRetryAttempted: boolean = false;

  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    this.applyFontScale(this.context.config?.fontSizeScale);
    this.appearanceRestored = restoreAppearance(this.context);
    this.publishVersionName();
    this.handleWant(want);
  }

  onConfigurationUpdate(config: Configuration): void {
    // A color-only configuration change must not reset a known larger font scale.
    if (config.fontSizeScale !== undefined) this.applyFontScale(config.fontSizeScale);
  }

  private publishVersionName(): void {
    let versionName: string = '';
    try {
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
      const name: string = info.versionName;
      // Only this package's display version belongs in the UI, never other bundle data.
      if (typeof name === 'string' && name.length <= 127 &&
        !/[^0-9A-Za-z_.{}]/.test(name) && /[0-9A-Za-z]/.test(name)) versionName = name;
    } catch {
      // Previewer or an unavailable bundle service cannot advertise a guessed version.
    }
    AppStorage.setOrCreate<string>('nishiVersionName', versionName);
  }

  private applyFontScale(scale: number | undefined): void {
    const sane: number = scale !== undefined && Number.isFinite(scale) && scale > 0 ? scale : 1;
    AppStorage.setOrCreate<number>('nishiFontScale', sane);
  }

  onNewWant(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    this.handleWant(want);
  }

  private handleWant(want: Want): void {
    try {
      if (want.uri) return;
      routeFormWant(want);
    } catch {
      // A malformed launch parameter must not prevent the home page from opening.
      hilog.warn(0x0000, 'Nishi', 'Ignored invalid navigation request.');
    }
  }

  onWindowStageCreate(stage: window.WindowStage): void {
    stage.loadContent('pages/Index', (error: BusinessError) => {
      if (error && error.code) {
        hilog.error(0x0000, 'Nishi', 'Failed to load Index: %{public}d', error.code);
        return;
      }
      if (!this.appearanceRestored && !this.appearanceRetryAttempted) {
        this.appearanceRetryAttempted = true;
        this.appearanceRestored = restoreAppearance(this.context);
        if (!this.appearanceRestored) hilog.warn(0x0000, 'Nishi', 'Could not restore appearance.');
      }
    });
  }

}
