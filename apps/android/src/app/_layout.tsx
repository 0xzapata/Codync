import '../polyfills'
import { Stack } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { appModel } from '../model/app-model'
import { useModel, useRetained } from '../model/use-model'
import { Dialog } from '../ui/Dialog'

export default function RootLayout() {
  const app = useModel(appModel)
  useModel(app.paired)
  // One dialog for everything worth interrupting for (RootView.swift's "Something went wrong"); it keeps its words while it fades out.
  const notice = app.notice
  const shown = useRetained(notice)
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Stack screenOptions={{ headerShown: false }} />
        <Dialog visible={notice !== null} onClose={app.dismissNotice} title={shown?.title ?? ''} message={shown?.message} actions={[]} cancel="OK" />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
