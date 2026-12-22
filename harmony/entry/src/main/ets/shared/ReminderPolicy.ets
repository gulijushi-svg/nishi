import { common } from '@kit.AbilityKit';
import { reminderAgentManager } from '@kit.BackgroundTasksKit';

// API 12 allows at most 30 active reminders per ordinary app. Leave one slot
// free to replace an existing reminder without cancelling it before publish.
export const NOTE_REMINDER_LIMIT: number = 29;

// Never include course titles, notes, device IDs or URLs in notification intents.
// Use the installed bundle name, even when a developer signs a local variant.
export function reminderTarget(context: common.Context, destination: string,
  noteId: number = 0): reminderAgentManager.WantAgent {
  const target: reminderAgentManager.WantAgent = {
    pkgName: context.applicationInfo.name,
    abilityName: 'EntryAbility'
  };
  if (destination === 'study' && Number.isSafeInteger(noteId) && noteId > 0) {
    target.parameters = { 'nishiReminder': 'study', 'nishiCourseNoteId': noteId };
  } else if (destination === 'study' || destination === 'tasks') {
    // Legacy local callers only; the strict launcher resolves actual saved course notes.
    target.parameters = { 'nishiReminder': destination };
  }
  return target;
}
