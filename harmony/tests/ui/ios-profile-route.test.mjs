import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const installed = new URL('../../entry/src/main/ets/', import.meta.url);
const defaultSource = installed;
const source = process.env.NISHI_QA_ETS ? pathToFileURL(process.env.NISHI_QA_ETS.replace(/\/$/,'') + '/') : defaultSource;
const from = name => readFileSync(new URL(name, source), 'utf8');
const ui = from('pages/Index.ets');
const profile = from('features/profile/ProfilePage.ets');
const timetable = from('features/schedule/SchedulePage.ets');
const profileHome = from('ui/ios/IOSProfileHome.ets');
const login = from('features/profile/TeachingLoginScreen.ets');
const part = (text, first, last) => {
  const i = text.indexOf(first), j = text.indexOf(last, i + first.length);
  assert.ok(j > i && i >= 0, `missing ${first} → ${last}`);
  return text.slice(i,j);
};

test('iOS Profile exposes the actual teaching form, guarded Web import, and iOS data preferences', () => {
  assert.match(profileHome, /title:\s*'教务系统'[\s\S]{0,280}this\.open\('teaching'\)/);
  assert.match(profileHome, /'离线演示模式'[\s\S]*this\.onDemo\(enabled\)/);
  assert.match(profileHome, /'清除本地缓存'[\s\S]*this\.clearCaches\(\)/);
  assert.match(profile, /IOSProfileHome\(\{/);
  assert.match(profile, /target:\s*string\)\s*=>\s*this\.openProfileHome\(target\)/);
  assert.match(profile, /TeachingLoginScreen\(\{ firstRun: false,/);
  assert.match(profile, /\.bindSheet\(this\.nativeForm, this\.teachingSheet\(\),/);
  assert.match(profile, /this\.actionRow\(learning \? '同步学习通课表与通知' : '登录或重新同步教务'/);
  assert.match(profile, /await signOutTeaching\(ctx\)/);
  assert.match(login, /NativeTeachingForm\(\{/);
  assert.match(login, /await\s+importTeachingWebSchedule\(/);
});

test('No-account users can choose an explicit durable manual schedule and add a course without auth', async () => {
  const state = await import(new URL('features/welcome/WelcomeState.ts', source));
  const manual = state.completeSetup(new state.WelcomeState(4, false), true);
  assert.equal(state.resolveSetupEntry(state.readWelcomeState(JSON.stringify(manual)), false, 0), 'main');
  assert.match(login, /Text\('仅手动使用课表'\)[\s\S]{0,500}this\.onManual\(\)/);
  assert.match(ui, /onManual: \(\) => \{ this\.finishWelcome\(true\) \}/);
  assert.match(ui, /Button\('仅手动使用课表'\)[\s\S]{0,710}this\.finishWelcome\(true\)/);
  assert.match(ui, /if \(this\.entryStage === 'failed'\) this\.manualScheduleChoice\(\)/);
  assert.doesNotMatch(ui, /setOrCreate<boolean>\('nishiTeachingConnected', true\)/);
  assert.match(ui, /SchedulePage\(\{/);
  assert.match(timetable, /accessibilityText\('添加课程'\)[\s\S]{0,140}this\.openAdd\(\)/);
  assert.match(timetable, /await\s+commitSchedule\(context,\s*saveCourse\(this\.book,/);
});

test('Profile campus services include the pickup route used by the services hub', () => {
  assert.match(profile, /title: '快递取件'/);
  assert.match(profile, /this\.go\('pickup'\)/);
  assert.match(profile, /this\.page === 'pickup'/);
  assert.match(profile, /ServicesPage\(\{ destination: this\.page, embedded: true, active: this\.active \}\)/);
});

test('PU entry is the real pocket route and profile version comes from the installed bundle', () => {
  assert.match(profileHome, /'PU 口袋'[\s\S]{0,300}interactive:\s*this\.pocketReady/);
  assert.match(profileHome, /'PU 口袋'[\s\S]{0,300}this\.open\('pocket'\)/);
  assert.match(ui, /onPocket: \(\) => \{ this\.pocketOpen = true \}/);
  assert.match(profile, /if \(target === 'pocket' && this\.onPocket !== undefined\)/);
  const source = part(profileHome, '  private aboutGroup()', '  build()');
  assert.doesNotMatch(source, /status:\s*'\d+\.\d+\.\d+'/);
  assert.match(source, /bundleVersion/);
  assert.match(profileHome, /@StorageProp\('nishiVersionName'\)\s+bundleVersion/);
  assert.match(profile, /IOSProfileHome\(\{[\s\S]{0,400}pocketReady:\s*true/);
});
