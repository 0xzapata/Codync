import { StyleSheet } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { ComputersScreen } from '../features/computers/ComputersScreen'
import { PairingFlow } from '../features/pairing/PairingFlow'
import { Welcome } from '../features/pairing/Welcome'
import { appModel } from '../model/app-model'
import { rootScreen } from '../model/root-screen'
import { useModel } from '../model/use-model'
import { Motion } from '../ui/motion'

/** welcome -> pairing -> the app (RootView.swift): decided by the paired computers, `welcomed` and the persisted `completed`. */
export default function Root() {
  const app = useModel(appModel)
  const paired = useModel(app.paired)
  const screen = rootScreen({ computers: paired.computers.length, welcomed: app.welcomed, completed: app.completed })
  return (
    <Animated.View key={screen} entering={FadeIn.duration(Motion.fade.duration)} exiting={FadeOut.duration(Motion.fade.duration)} style={styles.fill}>
      {screen === 'welcome' ? <Welcome onStart={app.welcome} /> : null}
      {screen === 'pair' ? <PairingFlow onPaired={() => undefined} onSkip={app.skip} onBack={app.backToWelcome} /> : null}
      {screen === 'main' ? <ComputersScreen /> : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({ fill: { ...StyleSheet.absoluteFill } })
