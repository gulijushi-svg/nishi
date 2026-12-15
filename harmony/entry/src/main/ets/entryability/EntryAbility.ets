import { AbilityConstant, Configuration, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { routeFormWant } from '../widget/FormRoute';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    } catch {
      hilog.warn(0x0000, 'Nishi', 'Could not set automatic color mode.');
    }
    this.applyFontScale(this.context.config?.fontSizeScale);
    this.handleWant(want);
  }

  onConfigurationUpdate(config: Configuration): void {
    this.applyFontScale(config.fontSizeScale);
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
      }
    });
  }

}
