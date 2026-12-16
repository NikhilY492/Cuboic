import { useState } from 'react'
import toast from 'react-hot-toast'
import { useTheme } from '../../contexts/ThemeContext'
import { PosIcon } from '../../components/PosIcons'

export default function ThemeAppearanceTab() {
  const {
    theme,
    isDark,
    setTheme,
    prefs,
    setPref,
    isTouchActive,
    isLiteActive,
    isFullscreen,
    fullscreenSupported,
    toggleFullscreen,
  } = useTheme()

  const [savedNotice, setSavedNotice] = useState('')

  const notify = (msg: string) => {
    setSavedNotice(msg)
    toast.success(msg)
    window.setTimeout(() => setSavedNotice(''), 2500)
  }

  return (
    <div>
      <div className="sg first">
        <h3>Appearance Theme</h3>
        <small>Choose light or dark mode across all POS terminals</small>
      </div>

      <div className="pfs" style={{ marginTop: 14, marginBottom: 20 }}>
        <button
          type="button"
          className={`pf ${!isDark ? 'on' : ''}`}
          onClick={() => {
            setTheme('light')
            notify('Switched to Light Mode')
          }}
        >
          <PosIcon name="sun" size={20} />
          <div>
            <b>Light Mode</b>
            <div style={{ fontSize: 12, color: 'var(--mu)' }}>Bright crisp daylight UI</div>
          </div>
        </button>

        <button
          type="button"
          className={`pf ${isDark ? 'on' : ''}`}
          onClick={() => {
            setTheme('dark')
            notify('Switched to Dark Mode')
          }}
        >
          <PosIcon name="moon" size={20} />
          <div>
            <b>Dark Mode</b>
            <div style={{ fontSize: 12, color: 'var(--mu)' }}>Low-glare night counter UI</div>
          </div>
        </button>
      </div>

      <div className="sg">
        <h3>POS Terminal Optimisation</h3>
        <small>Fine-tune touch targets, animations, and screen wake lock</small>
      </div>

      <div className="tgl">
        <div>
          <b>Touch Mode</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Larger hit targets &amp; bottom table picker ({isTouchActive ? 'Currently Active' : 'Desktop Pointer'})
          </div>
        </div>
        <div className="seg3" style={{ display: 'inline-flex' }}>
          {(['auto', 'on', 'off'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`btn ${prefs.touch === m ? '' : 'o'}`}
              style={{ border: 0 }}
              onClick={() => {
                setPref('touch', m)
                notify(`Touch mode set to ${m.toUpperCase()}`)
              }}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="tgl">
        <div>
          <b>Performance / Lite Mode</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Disable shadows and transitions for low-power tablets ({isLiteActive ? 'Lite On' : 'Standard'})
          </div>
        </div>
        <div className="seg3" style={{ display: 'inline-flex' }}>
          {(['auto', 'on', 'off'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`btn ${prefs.lite === m ? '' : 'o'}`}
              style={{ border: 0 }}
              onClick={() => {
                setPref('lite', m)
                notify(`Performance mode set to ${m.toUpperCase()}`)
              }}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="tgl">
        <div>
          <b>Large Item Cards</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Increase menu tile height &amp; price typography on the POS billing screen
          </div>
        </div>
        <button
          type="button"
          className={`sw ${prefs.big ? 'on' : ''}`}
          aria-pressed={prefs.big}
          onClick={() => {
            const next = !prefs.big
            setPref('big', next)
            notify(next ? 'Large item cards enabled' : 'Standard card density restored')
          }}
        />
      </div>

      <div className="tgl">
        <div>
          <b>Keep Screen On</b>
          <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
            Prevent terminal display from sleeping while billing is open
          </div>
        </div>
        <button
          type="button"
          className={`sw ${prefs.wake ? 'on' : ''}`}
          aria-pressed={prefs.wake}
          onClick={() => {
            const next = !prefs.wake
            setPref('wake', next)
            notify(next ? 'Screen wake lock requested' : 'Wake lock released')
          }}
        />
      </div>

      {fullscreenSupported && (
        <div className="tgl" style={{ borderBottom: 0 }}>
          <div>
            <b>Kiosk Full Screen</b>
            <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
              Expand terminal window edge-to-edge
            </div>
          </div>
          <button type="button" className="btn o" onClick={toggleFullscreen}>
            <PosIcon name="expand" size={16} />
            <span style={{ marginLeft: 8 }}>
              {isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            </span>
          </button>
        </div>
      )}

      {savedNotice && (
        <div style={{ marginTop: 14, color: 'var(--pr)', fontSize: 13, fontWeight: 600 }}>
          ✓ {savedNotice} (Active theme: {theme})
        </div>
      )}
    </div>
  )
}
