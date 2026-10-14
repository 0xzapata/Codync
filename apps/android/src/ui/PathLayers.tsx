import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated'
import Svg, { Path, type PathProps } from 'react-native-svg'

const AnimatedPath = Animated.createAnimatedComponent(Path)

/** One painted layer: the path data at `frame[index]`, in one color at one opacity. */
export type PathLayer = { color: string; opacity: number; strokeWidth?: number }

function Layer({ frame, index, layer }: { frame: SharedValue<string[]>; index: number; layer: PathLayer }) {
  // The path data changes every frame on the UI thread; React renders this once.
  const animatedProps = useAnimatedProps<PathProps>(() => ({ d: frame.get()[index] || 'M0 0' }))
  const stroked = layer.strokeWidth !== undefined
  return (
    <AnimatedPath
      animatedProps={animatedProps}
      fill={stroked ? 'none' : layer.color}
      fillOpacity={layer.opacity}
      stroke={stroked ? layer.color : 'none'}
      strokeOpacity={layer.opacity}
      strokeWidth={layer.strokeWidth}
      strokeLinecap="round"
    />
  )
}

/** An SVG square whose layers follow `frame`, a shared array of path data written by a frame callback. */
export function PathLayers({ size, frame, layers }: { size: number; frame: SharedValue<string[]>; layers: PathLayer[] }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {layers.map((layer, index) => (
        <Layer key={index} frame={frame} index={index} layer={layer} />
      ))}
    </Svg>
  )
}
