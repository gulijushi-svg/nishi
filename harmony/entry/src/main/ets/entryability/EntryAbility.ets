import { AbilityConstant, bundleManager, Configuration, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { routeFormWant } from '../widget/FormRoute';
import { restoreAppearance, watchAppearance } from '../features/profile/ProfilePreferences';

export default class EntryAbility extends UIAbility {
  private appearanceRestored: boolean = false;
  private appearanceRetryAttempted: boolean = false;
  private mainWindow: window.Window | undefined = undefined;

  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    this.applyFontScale(this.context.config?.fontSizeScale);
    this.appearanceRestored = restoreAppearance(this.context);
    watchAppearance((_mode: string): void => { this.syncSystemBarColors(); });
    this.publishVersionName();
    this.handleWant(want);
  }

  onConfigurationUpdate(config: Configuration): void {
    // A color-only configuration change must not reset a known larger font scale.
    if (config.fontSizeScale !== undefined) this.applyFontScale(config.fontSizeScale);
    this.syncSystemBarColors();
  }

  /** The system status/navigation bars must sit on the same canvas as the app (light #F2F2F7,
   * dark #000000). Without this the light theme showed a white strip above the grey page. */
  private syncSystemBarColors(): void {
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) return;
    let mode: string = AppStorage.get<string>('nishiAppAppearance') ?? 'system';
    let dark: boolean = mode === 'dark';
    if (mode !== 'dark' && mode !== 'light') {
      try {
        dark = this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
      } catch {
        dark = false;
      }
    }
    const bg: string = dark ? '#000000' : '#F2F2F7';
    const fg: string = dark ? '#FFFFFF' : '#000000';
    try {
      win.setWindowSystemBarProperties({ statusBarColor: bg, statusBarContentColor: fg,
        navigationBarColor: bg, navigationBarContentColor: fg }, (_err: BusinessError): void => {});
      win.setWindowBackgroundColor(bg);
    } catch {
      // A window without system bars (embedded/preview) still renders the page normally.
    }
  }

  private publishVersionName(): void {
    let versionName: string = '';
    try {
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
      const name: string = info.versionName;
      if (Number.isSafeInteger(info.versionCode) && info.versionCode > 0) {
        AppStorage.setOrCreate<number>('nishiVersionCode', info.versionCode);
      }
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
    try {
      this.mainWindow = stage.getMainWindowSync();
      this.syncSystemBarColors();
    } catch {
      this.mainWindow = undefined;
    }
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
      this.syncSystemBarColors();
    });
  }

}
