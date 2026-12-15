import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../../entry/src/main/resources/',import.meta.url)
function colors(theme,file) {
  return Object.fromEntries(JSON.parse(readFileSync(new URL(theme+'/element/'+file+'.json',root),'utf8')).color
    .map(({name,value})=>[name.replace(/^nishi_ios_sched_/,'').replace(/^pal_/,''),value]))
}
function lum(hex) {
  return hex.slice(1).match(/../g).reduce((out,pair,i)=>{
    const c=parseInt(pair,16)/255
    return out+(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)*[0.2126,0.7152,0.0722][i]
  },0)
}
function min(a,b,minimum,label) {
  const l=[lum(a),lum(b)].sort((x,y)=>x-y)
  const ratio=(l[1]+0.05)/(l[0]+0.05)
  assert.ok(ratio>=minimum,label+' '+ratio.toFixed(2)+':1')
}
for (const theme of ['base','dark']) {
  test(theme+' iOS timetable: contrast-safe text and calendar marker without altering canvas',()=>{
    const c=colors(theme,'ios_schedule_color')
    for (const bg of ['surface','canvas','surface_alt','control']) {
      for (const fg of ['secondary','tertiary','blue_ink','red_ink']) min(c[fg],c[bg],4.5,fg+'/'+bg)
    }
    min(c.blue_ink,c.blue_soft,4.5,'week/today badge')
    min(c.red_ink,c.blue_soft,4.5,'course conflict')
    min('#FFFFFF',c.blue_filled,4.5,'white labels in selected dates and controls')
    min(c.calendar_dot,c.surface,3,'green calendar course marker')
    const p=colors(theme,'ios_course_color')
    for (let i=0;i<12;i++) {
      for (const fg of ['title','body']) min(p[fg+'_'+i],p['box_'+i],4.5,fg+' palette '+i)
    }
  })
}
