import { render } from 'preact'
import './styles/app.css'
import { applyAppearance, loadAppearance } from './theme'
import { App } from './App'

// 首帧立即应用已选主题配色，避免白屏或闪烁
const initPref = loadAppearance()
applyAppearance(initPref.palette, initPref.mode, initPref.ui)

render(<App />, document.getElementById('app')!)
