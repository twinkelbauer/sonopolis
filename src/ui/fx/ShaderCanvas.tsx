import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/** Uniforms every ShaderCanvas fragment shader gets for free. */
export interface BaseUniforms {
  /** Seconds since mount. */
  uTime: { value: number }
  /** Drawing buffer size in pixels. */
  uRes: { value: THREE.Vector2 }
  /** Pointer position, -1..1 on both axes (y up), eased. */
  uMouse: { value: THREE.Vector2 }
}

type Uniforms = Record<string, THREE.IUniform>

interface Props {
  /** GLSL fragment shader. Write premultiplied color to gl_FragColor (rgb <= a). */
  fragmentShader: string
  /** Extra uniforms, created once on mount. */
  uniforms?: Uniforms
  /** Called every frame before rendering, e.g. to animate custom uniforms. */
  onFrame?: (u: Uniforms & BaseUniforms, dt: number) => void
  className?: string
}

const vertexShader = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/**
 * Fullscreen three.js canvas running one fragment shader. The cheapest way to
 * add a GPU effect to the UI: write a shader, drop this component in.
 */
export function ShaderCanvas({ fragmentShader, uniforms, onFrame, className }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const frameCb = useRef(onFrame)
  frameCb.current = onFrame

  useEffect(() => {
    const el = host.current
    if (!el) return

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, premultipliedAlpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0x000000, 0)
    el.appendChild(renderer.domElement)

    const u = {
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2() },
      uMouse: { value: new THREE.Vector2() },
      ...uniforms,
    } as Uniforms & BaseUniforms

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, depthTest: false })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    scene.add(mesh)

    const resize = () => {
      renderer.setSize(el.clientWidth, el.clientHeight)
      renderer.getDrawingBufferSize(u.uRes.value)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    const target = new THREE.Vector2()
    const onMove = (e: PointerEvent) => {
      target.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2)
    }
    window.addEventListener('pointermove', onMove)

    const clock = new THREE.Clock()
    let raf = 0
    const loop = () => {
      const dt = Math.min(clock.getDelta(), 0.1)
      u.uTime.value += dt
      u.uMouse.value.lerp(target, 1 - Math.exp(-dt * 3))
      frameCb.current?.(u, dt)
      renderer.render(scene, camera)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      mesh.geometry.dispose()
      material.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
    // Shader and uniforms are fixed for the component's lifetime.
  }, [])

  return <div ref={host} className={className} />
}
