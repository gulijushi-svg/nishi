import { Want } from '@kit.AbilityKit'
import { localDestination } from './LaunchModel'

// Called by EntryAbility on both cold launch and onNewWant. The only result of
// a recognized message is opening a local tab; it can never start a transaction.
export function routeFormWant(want: Want): void {
  const destination = localDestination(want.parameters?.['params'], want.parameters?.['nishiReminder'],
    want.parameters?.['nishiCourseNoteId'])
  if (destination.length > 0) AppStorage.setOrCreate<string>('nishiLaunchRoute', destination)
}
