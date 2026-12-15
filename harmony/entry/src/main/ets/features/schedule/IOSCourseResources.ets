/** Adaptive UIKit HSB palette, generated per the pinned NishiTheme.swift constants. */
const BOX: Resource[] = [
  $r('app.color.nishi_ios_sched_pal_box_0'),
  $r('app.color.nishi_ios_sched_pal_box_1'),
  $r('app.color.nishi_ios_sched_pal_box_2'),
  $r('app.color.nishi_ios_sched_pal_box_3'),
  $r('app.color.nishi_ios_sched_pal_box_4'),
  $r('app.color.nishi_ios_sched_pal_box_5'),
  $r('app.color.nishi_ios_sched_pal_box_6'),
  $r('app.color.nishi_ios_sched_pal_box_7'),
  $r('app.color.nishi_ios_sched_pal_box_8'),
  $r('app.color.nishi_ios_sched_pal_box_9'),
  $r('app.color.nishi_ios_sched_pal_box_10'),
  $r('app.color.nishi_ios_sched_pal_box_11')
]

const TITLE: Resource[] = [
  $r('app.color.nishi_ios_sched_pal_title_0'),
  $r('app.color.nishi_ios_sched_pal_title_1'),
  $r('app.color.nishi_ios_sched_pal_title_2'),
  $r('app.color.nishi_ios_sched_pal_title_3'),
  $r('app.color.nishi_ios_sched_pal_title_4'),
  $r('app.color.nishi_ios_sched_pal_title_5'),
  $r('app.color.nishi_ios_sched_pal_title_6'),
  $r('app.color.nishi_ios_sched_pal_title_7'),
  $r('app.color.nishi_ios_sched_pal_title_8'),
  $r('app.color.nishi_ios_sched_pal_title_9'),
  $r('app.color.nishi_ios_sched_pal_title_10'),
  $r('app.color.nishi_ios_sched_pal_title_11')
]

const BODY: Resource[] = [
  $r('app.color.nishi_ios_sched_pal_body_0'),
  $r('app.color.nishi_ios_sched_pal_body_1'),
  $r('app.color.nishi_ios_sched_pal_body_2'),
  $r('app.color.nishi_ios_sched_pal_body_3'),
  $r('app.color.nishi_ios_sched_pal_body_4'),
  $r('app.color.nishi_ios_sched_pal_body_5'),
  $r('app.color.nishi_ios_sched_pal_body_6'),
  $r('app.color.nishi_ios_sched_pal_body_7'),
  $r('app.color.nishi_ios_sched_pal_body_8'),
  $r('app.color.nishi_ios_sched_pal_body_9'),
  $r('app.color.nishi_ios_sched_pal_body_10'),
  $r('app.color.nishi_ios_sched_pal_body_11')
]

const DOT: Resource[] = [
  $r('app.color.nishi_ios_sched_pal_dot_0'),
  $r('app.color.nishi_ios_sched_pal_dot_1'),
  $r('app.color.nishi_ios_sched_pal_dot_2'),
  $r('app.color.nishi_ios_sched_pal_dot_3'),
  $r('app.color.nishi_ios_sched_pal_dot_4'),
  $r('app.color.nishi_ios_sched_pal_dot_5'),
  $r('app.color.nishi_ios_sched_pal_dot_6'),
  $r('app.color.nishi_ios_sched_pal_dot_7'),
  $r('app.color.nishi_ios_sched_pal_dot_8'),
  $r('app.color.nishi_ios_sched_pal_dot_9'),
  $r('app.color.nishi_ios_sched_pal_dot_10'),
  $r('app.color.nishi_ios_sched_pal_dot_11')
]

const BORDER: Resource[] = [
  $r('app.color.nishi_ios_sched_pal_border_0'),
  $r('app.color.nishi_ios_sched_pal_border_1'),
  $r('app.color.nishi_ios_sched_pal_border_2'),
  $r('app.color.nishi_ios_sched_pal_border_3'),
  $r('app.color.nishi_ios_sched_pal_border_4'),
  $r('app.color.nishi_ios_sched_pal_border_5'),
  $r('app.color.nishi_ios_sched_pal_border_6'),
  $r('app.color.nishi_ios_sched_pal_border_7'),
  $r('app.color.nishi_ios_sched_pal_border_8'),
  $r('app.color.nishi_ios_sched_pal_border_9'),
  $r('app.color.nishi_ios_sched_pal_border_10'),
  $r('app.color.nishi_ios_sched_pal_border_11')
]

export class IOSCourseResources {
  box: Resource = BOX[0]
  title: Resource = TITLE[0]
  body: Resource = BODY[0]
  dot: Resource = DOT[0]
  border: Resource = BORDER[0]
}

export function iosCourseResources(index: number): IOSCourseResources {
  const i: number = ((index % 12) + 12) % 12
  const result: IOSCourseResources = new IOSCourseResources()
  result.box = BOX[i]
  result.title = TITLE[i]
  result.body = BODY[i]
  result.dot = DOT[i]
  result.border = BORDER[i]
  return result
}
