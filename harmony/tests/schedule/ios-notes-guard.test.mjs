import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const page=readFileSync(new URL('../../entry/src/main/ets/features/schedule/SchedulePage.ets',import.meta.url),'utf8')
const detail=readFileSync(new URL('../../entry/src/main/ets/features/schedule/IOSCourseDetail.ets',import.meta.url),'utf8')

function useGuard() {
  const methods=['courseNoteOpen','relayCourseNotesBack','requestDetailsDismiss','handleOverlayDismiss','requestBack']
    .map(name=>{
      const start=page.indexOf('  private '+name+'(')
      assert.ok(start>=0,name)
      return page.slice(start,page.indexOf('\n  }',start)+4)
    }).join('\n')
  const store=new Map()
  const ctor=new Function('AppStorage', stripTypeScriptTypes(`class Subject {
    live=true; busy=false; notesEditing=false; sheetOpen=true; sheetKind='detail'; dialogOpen=false; arranging=false;
    closeSheet(){ this.sheetOpen=false }; closeDialog(){ this.dialogOpen=false }; endArrange(){ this.arranging=false };
    ${methods}
  }`,{ mode:'strip' })+ '\nreturn Subject;')
  const state=new (ctor({get:key=>store.get(key), setOrCreate:(key,value)=>store.set(key,value)}))()
  return {state,store}
}
test('dirty notes: Back, Done and outer sheet swipe relay to child without closing or switching',()=>{
  for (const signal of ['requestBack','requestDetailsDismiss','handleOverlayDismiss']) {
    const {state,store}=useGuard()
    state.notesEditing=true
    let dismissed=0
    state[signal]({dismiss:()=>dismissed++})
    assert.equal(dismissed,0,signal)
    assert.equal(state.sheetOpen,true,signal)
    assert.equal(store.get('nishiCourseNoteBack'),1,signal)
    assert.equal(store.has('nishiContinueTab'),false,signal)
  }
})
test('clean or unrelated sheets close normally, while a busy operation does not dismiss',()=>{
  const {state,store}=useGuard()
  state.busy=true
  state.notesEditing=true
  let dismissed=0
  state.handleOverlayDismiss({dismiss:()=>dismissed++})
  assert.equal(dismissed,0)
  assert.equal(store.has('nishiCourseNoteBack'),false)
  state.busy=false
  state.sheetKind='hidden'
  state.handleOverlayDismiss({dismiss:()=>dismissed++})
  assert.equal(dismissed,1)
  state.sheetKind='detail'
  state.notesEditing=false
  state.requestBack()
  assert.equal(state.sheetOpen,false)
  assert.equal(store.get('nishiContinueTab'),1)
})
test('the sheet hooks and hide control actually invoke the guard',()=>{
  assert.match(page,/onWillDismiss: \(action: DismissSheetAction\) => this\.handleOverlayDismiss\(action\)/)
  assert.match(page,/onClose: \(\) => this\.requestDetailsDismiss\(\)/)
  assert.match(page,/proposal\.id <= 0 \|\| this\.courseNoteOpen\(\)/)
  assert.match(detail,/\.enabled\(!this\.busy && !this\.notesEditing\)/)
  assert.match(detail,/if \(!this\.notesEditing && this\.onHide/)
})
