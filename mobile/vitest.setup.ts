import { vi } from 'vitest'

// Native SVG's generated components import Flow-only native subpaths outside the RN host mocks.
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Svg: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  Ellipse: 'Ellipse',
  G: 'G',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop'
}))

// The reserved-regions, pencilkit and ipad-ux modules are iOS-only native code; tests run as a platform without them.
vi.mock('./modules/orca-reserved-regions/src', () => ({ OrcaReservedRegions: null }))
vi.mock('./modules/orca-pencilkit/src', () => ({ OrcaPencilKit: null }))
vi.mock('./modules/orca-pencilkit/src/index', () => ({ OrcaPencilKit: null }))
vi.mock('./modules/orca-ipad-ux/src', () => ({ OrcaIpadUx: null }))
vi.mock('./modules/orca-ipad-ux/src/index', () => ({ OrcaIpadUx: null }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
