import { Link } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { environment } from '../environment'

export default function Home() {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{environment.name}</Text>
      <Text style={styles.subtitle}>Pair with your computer</Text>
      {environment.environment === 'dev' ? (
        <Link href="/kit" style={styles.link}>
          UI kit
        </Link>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  title: { fontSize: 28, fontWeight: '600' },
  subtitle: { fontSize: 16, opacity: 0.6 },
  link: { marginTop: 24, fontSize: 14, opacity: 0.5, padding: 12 },
})
