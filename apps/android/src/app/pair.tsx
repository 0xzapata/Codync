import { useRouter } from 'expo-router'
import { PairingFlow } from '../features/pairing/PairingFlow'

/**
 * Pairing another computer, opened from the computers list. A pushed page rather than a sheet: the camera, the
 * keyboard and the two-step slide want the whole screen, and the system Back button closes it like any page.
 * It is also the only route a `pair` path can reach, so a pairing link can never land on an unmatched-route screen.
 */
export default function Pair() {
  const router = useRouter()
  const close = () => router.back()
  return <PairingFlow onPaired={close} onSkip={close} onBack={close} />
}
