import { StyleSheet, Text, View } from 'react-native'
import { environment } from '../environment'

export default function Home() {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{environment.name}</Text>
      <Text style={styles.subtitle}>Pair with your computer</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  title: { fontSize: 28, fontWeight: '600' },
  subtitle: { fontSize: 16, opacity: 0.6 },
})
