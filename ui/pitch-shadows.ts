import * as T from 'three'
import type { PitchFrame } from '@/lib/pitch-motion'
import type { AthletePose } from './athlete-pose'

// One instanced pass for the projected bones and contact shadows. Keeping
// these on the pitch avoids a second render of both teams on mobile GPUs.
export function pitchShadows(scene: T.Scene) {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
     varying vec2 vLocal;
     varying vec3 vShade;
     void main(){
       vLocal=uv*2.-1.;
       vShade=instanceColor;
       gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
     }`,
    fragmentShader: `
     varying vec2 vLocal;
     varying vec3 vShade;
     void main(){
       vec2 p=vec2(max(abs(vLocal.x)*vShade.g-vShade.g+1.,0.),vLocal.y);
       float opacity = vShade.r * (1.0-smoothstep(vShade.b,1.,length(p)));
       gl_FragColor=vec4(.008,.025,.067,opacity);
     }`,
  })
  const plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const shadows = new T.InstancedMesh(plane, mat, 22 * 16 + 1)
  shadows.frustumCulled = false
  shadows.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const shade = new T.InstancedBufferAttribute(new Float32Array(shadows.count * 3), 3)
  shadows.instanceColor = shade.setUsage(T.DynamicDrawUsage)
  const matrices = shadows.instanceMatrix.array
  scene.add(shadows)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    tmp = new T.Vector3()
  function stripe(x: number, z: number, u: number, v: number, r: number, density: number, core: number) {
    // Construct the strip's local X and Z axes from its endpoints. With 12
    // shadows per player this avoids hundreds of Euler rotations every frame.
    const dx = u - x,
      dz = v - z
    const len = Math.sqrt(dx * dx + dz * dz)
    const side = len + 2 * r
    const c = len ? dx / len : 1,
      s = len ? dz / len : 0
    // InstancedMesh starts with identity matrices. Only the two horizontal
    // axes and the centre change. The shader consumes raw values, not RGB.
    const index = shadows.count++
    const at = index * 16
    matrices[at] = c * side
    matrices[at + 2] = s * side
    matrices[at + 8] = -s * r * 2
    matrices[at + 10] = c * r * 2
    matrices[at + 12] = (x + u) * 0.5
    matrices[at + 13] = 0.022
    matrices[at + 14] = (z + v) * 0.5
    shade.setXYZ(index, density, side / (2 * r), core)
  }
  function project(p: T.Vector3, q: T.Vector3, r: number) {
    const h = Math.max(0, (p.y + q.y) * 0.5)
    stripe(
      p.x - p.y * 0.58,
      p.z + p.y * 0.34,
      q.x - q.y * 0.58,
      q.z + q.y * 0.34,
      r + 0.048 * h,
      0.175 / (1 + 0.19 * h),
      0.32,
    )
  }
  function draw(pose: AthletePose) {
    a.setFromMatrixPosition(pose.body)
    b.setFromMatrixPosition(pose.head)
    project(a, b, 0.217)
    stripe(a.x - 0.16, a.z, a.x + 0.14, a.z, 0.62, 0.167, 0)
    for (const { hip, knee, ankle, boot, shoulder, elbow, wrist } of pose.limbs) {
      a.copy(hip).applyMatrix4(pose.body)
      b.copy(knee).applyMatrix4(pose.body)
      project(a, b, 0.124)
      a.copy(ankle).applyMatrix4(pose.body)
      project(b, a, 0.089)
      tmp.set(0, 0, 0.174).applyQuaternion(boot).add(ankle).applyMatrix4(pose.body)
      const opacity = 0.42 / (1 + Math.max(0, a.y - 0.085) * 11)
      stripe(a.x, a.z, tmp.x, tmp.z, 0.143, opacity, 0.025)
      a.copy(shoulder).applyMatrix4(pose.body)
      b.copy(elbow).applyMatrix4(pose.body)
      project(a, b, 0.087)
      a.copy(wrist).applyMatrix4(pose.body)
      project(b, a, 0.072)
    }
  }
  return {
    begin() {
      shadows.count = 0
    },
    draw,
    end({ ball }: PitchFrame) {
      stripe(ball.x, ball.y, ball.x, ball.y, 0.175 + 0.045 * ball.z, 0.57 / (1 + ball.z * 0.92), 0.29)
      shadows.instanceMatrix.needsUpdate = true
      shade.needsUpdate = true
    },
    dispose() {
      scene.remove(shadows)
      shadows.dispose()
      plane.dispose()
      mat.dispose()
    },
  }
}
