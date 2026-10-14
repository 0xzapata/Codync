import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Dialog } from '../../ui/Dialog'
import { CardForm } from '../../ui/CardForm'
import { CardSection } from '../../ui/CardSection'
import { Icon } from '../../ui/Icon'
import { PressScale } from '../../ui/PressScale'
import { Spinner } from '../../ui/Spinner'
import { ScreenHeader } from '../../ui/ScreenHeader'
import { useColors } from '../../ui/theme'
import { environment } from '../../environment'
import { appModel } from '../../model/app-model'
import { useModel, useModels, useRetained } from '../../model/use-model'
import { ComputerRow } from './ComputerRow'

/** The paired computers and their connection. Stands in for the bot list until the bots slice (codync-j9c.7) replaces it. */
export function ComputersScreen() {
  const colors = useColors()
  const router = useRouter()
  const app = useModel(appModel)
  const paired = useModel(appModel.paired)
  useModels([...paired.stores.values()]) // any store's connection can change another computer's "older copy" line
  const [forgetting, setForgetting] = useState<string | null>(null)
  const target = useRetained(paired.computers.find((c) => c.id === forgetting) ?? null)

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader title="Computers" />
      <CardForm>
        <CardSection footer="Each bot runs on its own computer.">
          {[
            ...paired.computers.flatMap((computer) => {
              const store = paired.stores.get(computer.id)
              return store ? [<ComputerRow key={computer.id} store={store} stale={paired.isStale(computer.id)} onForget={() => setForgetting(computer.id)} />] : []
            }),
            ...(app.link.kind === 'pairing'
              ? [
                  <View key="linking" style={styles.pair} accessibilityLiveRegion="polite">
                    <Spinner size={22} label="Pairing" />
                    <Text style={[styles.pairLabel, { color: colors.secondary }]}>Pairing…</Text>
                  </View>,
                ]
              : []),
            <PressScale key="pair" accessibilityRole="button" accessibilityLabel="Pair a computer" onPress={() => router.push('/pair')} style={styles.pair}>
              <Icon name="qrcode.viewfinder" size={22} color={colors.text} />
              <Text style={[styles.pairLabel, { color: colors.text }]}>Pair a computer</Text>
            </PressScale>,
          ]}
        </CardSection>
        {environment.environment === 'dev' ? (
          <PressScale accessibilityRole="link" accessibilityLabel="UI kit" onPress={() => router.push('/kit')} style={styles.kit}>
            <Text style={{ color: colors.tertiary, fontSize: 13 }}>UI kit</Text>
          </PressScale>
        ) : null}
      </CardForm>

      <Dialog
        visible={forgetting !== null}
        onClose={() => setForgetting(null)}
        title={`Remove ${target?.name ?? 'computer'}?`}
        message="Its bots and conversations stay on that computer. You can pair again any time."
        actions={[{ title: 'Remove', destructive: true, onPress: () => target && paired.forget(target.id) }]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 },
  pairLabel: { fontSize: 16 },
  kit: { alignSelf: 'center', padding: 12 },
})
