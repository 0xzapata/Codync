import { updateNeededText } from '@core/update-needed-text'
import { Button } from '../components/Controls'
import { Icon } from '../components/Icon'
import { font } from '../lib/fonts'
import { useApp, useStore } from '../store/context'

/**
 * Says which side has to update before this app and a computer can work together, and offers
 * the update where this app can start it. Shown instead of the composer and above the bots.
 */
export function UpdateNeededCard() {
  const app = useApp()
  const store = useStore()
  const mismatch = store.mismatch
  if (!mismatch) return null
  // This app updates itself; on macOS and Windows this computer's own host is put back on the
  // app's bundled copy. Linux has no bundled host, so the card says how to update it instead.
  const action: [string, () => void] | null =
    mismatch.kind === 'updateApp'
      ? ['Update Codync', () => window.codync.updates.check()]
      : store === app.local && !app.host.dev && window.codync.platform !== 'linux'
        ? [`Update ${store.hostName}`, () => window.codync.host.restart()]
        : null
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: 14, background: 'var(--surface)', borderRadius: 16 }}>
      <Icon name="arrow.down.circle" size={15} color="var(--warning)" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
        <div style={{ ...font('subheadline', 'semibold'), color: 'var(--text)' }}>{updateNeededText.title(mismatch, store.hostName)}</div>
        <div style={{ ...font('footnote'), color: 'var(--secondary)' }}>
          {updateNeededText.detail(mismatch, store.hostName, store.hostVersion?.version, store.hello?.os, action === null)}
        </div>
        {action ? (
          <Button onClick={action[1]} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            {action[0]}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
