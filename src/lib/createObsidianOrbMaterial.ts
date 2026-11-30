import * as THREE from 'three';

export interface ObsidianOrbUniforms {
  uSceneBuffer: { value: THREE.Texture | null };
  uHasSceneBuffer: { value: number };
  uViewProjMatrix: { value: THREE.Matrix4 };
  uTime: { value: number };
  uChromaticAberration: { value: number };
  uAccentTint: { value: THREE.Color };
  uAccentStrength: { value: number };
  uOrbIor: { value: number };
  uPulse: { value: number };
}

export interface ObsidianOrbMaterial extends THREE.MeshPhysicalMaterial {
  orbUniforms: ObsidianOrbUniforms;
}

export interface ObsidianOrbOptions {
  accentColor?: THREE.ColorRepresentation;
  accentStrength?: number;
  ior?: number;
  roughness?: number;
  chromaticAberration?: number;
  envMapIntensity?: number;
}

/**
 * Dark-Field Obsidian Refractive Crystal Orb Material (obsidian-orb-v1-darkfield).
 *
 * Brings the deep black-contrast chiaroscuro refraction and vivid RGB chromatic dispersion
 * of the main TorusKnotCore to all 5 orbiting SatelliteOrbs with ZERO recursive FBO cost:
 *  - Sets native `transmission = 0` so Three.js never triggers extra transmission passes
 *    inside TorusKnotCore's FBO capture.
 *  - Samples 1 shared low-res scene buffer (`uSceneBuffer`) along 3 dispersed RGB chord rays
 *    so rings, caustic backdrop waves, and the central sculpture bend cleanly through each orb.
 *  - Traces exact 2-bounce analytical sphere refraction (T2) + back-wall Total Internal Reflection
 *    (R2) per R/G/B channel against the azimuth-aligned pitch-black Studio HDRI (`liquid-studio.hdr`).
 *  - Preserves deep obsidian glass voids with subtle (~18%) Beer-Lambert spectral tint per orb
 *    and smooth prismatic pulse reactivity on Aumovio hover / SAP pipeline simulation.
 */
export function createObsidianOrbMaterial(
  options: ObsidianOrbOptions = {}
): ObsidianOrbMaterial {
  const {
    accentColor = '#38bdf8',
    accentStrength = 0.18,
    ior = 1.54,
    roughness = 0.02,
    chromaticAberration = 0.3,
    envMapIntensity = 1.15,
  } = options;

  const orbUniforms: ObsidianOrbUniforms = {
    uSceneBuffer: { value: null },
    uHasSceneBuffer: { value: 0 },
    uViewProjMatrix: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
    uChromaticAberration: { value: chromaticAberration },
    uAccentTint: { value: new THREE.Color(accentColor) },
    uAccentStrength: { value: accentStrength },
    uOrbIor: { value: ior },
    uPulse: { value: 0 },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#02040a'),
    transmission: 0,
    ior,
    roughness,
    metalness: 0,
    clearcoat: 0,
    iridescence: 0,
    specularIntensity: 1.0,
    specularColor: new THREE.Color('#ffffff'),
    envMapIntensity,
  }) as ObsidianOrbMaterial;

  mat.orbUniforms = orbUniforms;
  mat.customProgramCacheKey = () => 'obsidian-orb-v1-darkfield';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSceneBuffer = orbUniforms.uSceneBuffer;
    shader.uniforms.uHasSceneBuffer = orbUniforms.uHasSceneBuffer;
    shader.uniforms.uViewProjMatrix = orbUniforms.uViewProjMatrix;
    shader.uniforms.uTime = orbUniforms.uTime;
    shader.uniforms.uChromaticAberration = orbUniforms.uChromaticAberration;
    shader.uniforms.uAccentTint = orbUniforms.uAccentTint;
    shader.uniforms.uAccentStrength = orbUniforms.uAccentStrength;
    shader.uniforms.uOrbIor = orbUniforms.uOrbIor;
    shader.uniforms.uPulse = orbUniforms.uPulse;

    shader.vertexShader =
      /* glsl */ `
      varying vec3 vOrbWorldPos;
      varying vec3 vOrbCenterWorld;
      varying vec3 vOrbRadialWorld;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */ `
      #include <project_vertex>
      vec4 orbWorldPos4 = modelMatrix * vec4( transformed, 1.0 );
      vOrbWorldPos = orbWorldPos4.xyz;
      vOrbCenterWorld = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
      vOrbRadialWorld = normalize( orbWorldPos4.xyz - vOrbCenterWorld + vec3( 1e-6 ) );
      `
    );

    shader.fragmentShader =
      /* glsl */ `
      uniform sampler2D uSceneBuffer;
      uniform float uHasSceneBuffer;
      uniform mat4 uViewProjMatrix;
      uniform float uTime;
      uniform float uChromaticAberration;
      uniform vec3 uAccentTint;
      uniform float uAccentStrength;
      uniform float uOrbIor;
      uniform float uPulse;

      varying vec3 vOrbWorldPos;
      varying vec3 vOrbCenterWorld;
      varying vec3 vOrbRadialWorld;

      vec2 orbProjectUv( vec3 worldPt ) {
        vec4 clip = uViewProjMatrix * vec4( worldPt, 1.0 );
        vec2 ndc = clip.xy / max( clip.w, 1e-4 );
        return clamp( ndc * 0.5 + 0.5, vec2( 0.002 ), vec2( 0.998 ) );
      }
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <transmission_fragment>',
      /* glsl */ `
      {
        vec3 orbV = normalize( cameraPosition - vOrbWorldPos );
        vec3 orbNBase = normalize( inverseTransformDirection( normal, viewMatrix ) );
        vec3 orbNRadial = normalize( vOrbRadialWorld );
        float orbRadius = max( length( vOrbWorldPos - vOrbCenterWorld ), 0.02 );

        // Gentle liquid-crystal optical ripple synced with main core
        vec3 orbWave = vec3(
          sin( vOrbWorldPos.y * 8.5 + uTime * 1.15 ) * cos( vOrbWorldPos.z * 7.8 - uTime * 0.9 ),
          sin( vOrbWorldPos.z * 8.8 - uTime * 1.05 ) * cos( vOrbWorldPos.x * 8.2 + uTime * 1.1 ),
          sin( vOrbWorldPos.x * 7.9 + uTime * 0.95 ) * cos( vOrbWorldPos.y * 8.4 - uTime * 1.0 )
        );
        vec3 orbN = normalize( orbNBase + orbWave * 0.055 );
        float ndv = clamp( dot( orbN, orbV ), 0.0, 1.0 );

        // Dynamic chromatic dispersion spread (wide crisp prism fringes)
        float ca = max( 0.02, uChromaticAberration + uPulse * 0.22 );
        float iorR = max( 1.08, uOrbIor );
        float iorG = iorR * ( 1.0 + ca * 0.34 );
        float iorB = iorR * ( 1.0 + ca * 0.68 );

        // Entry Snell's Law rays for R, G, B
        vec3 t1R = refract( -orbV, orbN, 1.0 / iorR );
        vec3 t1G = refract( -orbV, orbN, 1.0 / iorG );
        vec3 t1B = refract( -orbV, orbN, 1.0 / iorB );
        if ( length( t1R ) < 0.001 ) t1R = -orbV;
        if ( length( t1G ) < 0.001 ) t1G = -orbV;
        if ( length( t1B ) < 0.001 ) t1B = -orbV;
        t1R = normalize( t1R );
        t1G = normalize( t1G );
        t1B = normalize( t1B );

        // Exact analytical chord distances & exit points through the crystal sphere
        float chordR = max( 0.15, -2.0 * dot( orbNRadial, t1R ) ) * orbRadius;
        float chordG = max( 0.15, -2.0 * dot( orbNRadial, t1G ) ) * orbRadius;
        float chordB = max( 0.15, -2.0 * dot( orbNRadial, t1B ) ) * orbRadius;

        vec3 exitN_R = normalize( orbNRadial + t1R * ( chordR / orbRadius ) );
        vec3 exitN_G = normalize( orbNRadial + t1G * ( chordG / orbRadius ) );
        vec3 exitN_B = normalize( orbNRadial + t1B * ( chordB / orbRadius ) );

        // 1. Real screen-space RGB refraction of rings, dark waves & main TorusKnot behind orb
        vec3 sceneRefr = vec3( 0.008, 0.012, 0.026 );
        if ( uHasSceneBuffer > 0.5 ) {
          // Slightly amplify lens bending for small spheres so background distortion is legible
          vec2 uvR = orbProjectUv( vOrbWorldPos + t1R * ( chordR * 2.15 ) );
          vec2 uvG = orbProjectUv( vOrbWorldPos + t1G * ( chordG * 2.15 ) );
          vec2 uvB = orbProjectUv( vOrbWorldPos + t1B * ( chordB * 2.15 ) );
          float sR = texture2D( uSceneBuffer, uvR ).r;
          float sG = texture2D( uSceneBuffer, uvG ).g;
          float sB = texture2D( uSceneBuffer, uvB ).b;
          sceneRefr = vec3( sR, sG, sB );
        }

        // 2. Exact 2-bounce chromatic exit refraction (T2) + back-wall TIR bounce (R2) in Studio HDRI
        vec3 prismEnv = vec3( 0.0 );
        #ifdef ENVMAP_TYPE_CUBE_UV
          vec3 t2R = refract( t1R, -exitN_R, iorR );
          vec3 t2G = refract( t1G, -exitN_G, iorG );
          vec3 t2B = refract( t1B, -exitN_B, iorB );

          vec3 r2R = normalize( reflect( t1R, -exitN_R ) );
          vec3 r2G = normalize( reflect( t1G, -exitN_G ) );
          vec3 r2B = normalize( reflect( t1B, -exitN_B ) );

          float tirR = length( t2R ) < 0.001 ? 1.0 : 0.0;
          float tirG = length( t2G ) < 0.001 ? 1.0 : 0.0;
          float tirB = length( t2B ) < 0.001 ? 1.0 : 0.0;

          vec3 dirR = tirR > 0.5 ? r2R : normalize( t2R );
          vec3 dirG = tirG > 0.5 ? r2G : normalize( t2G );
          vec3 dirB = tirB > 0.5 ? r2B : normalize( t2B );

          // Crisp transmitted studio strip beams (lod = 0.015 -> pure clear crystal, zero fog)
          vec3 transEnv;
          transEnv.r = textureCubeUV( envMap, envMapRotation * dirR, 0.015 ).r;
          transEnv.g = textureCubeUV( envMap, envMapRotation * dirG, 0.015 ).g;
          transEnv.b = textureCubeUV( envMap, envMapRotation * dirB, 0.015 ).b;

          // Back-wall concave internal reflection (creates ephemeral dark-field obsidian ribbons)
          vec3 innerEnv;
          innerEnv.r = textureCubeUV( envMap, envMapRotation * r2R, 0.02 ).r;
          innerEnv.g = textureCubeUV( envMap, envMapRotation * r2G, 0.02 ).g;
          innerEnv.b = textureCubeUV( envMap, envMapRotation * r2B, 0.02 ).b;

          // Soft knee prevents incandescent white blowout while keeping colors razor vivid
          vec3 combinedEnv = ( transEnv * 0.72 + innerEnv * 0.62 ) * envMapIntensity;
          prismEnv = combinedEnv / ( vec3( 1.0 ) + max( combinedEnv - vec3( 1.35 ), vec3( 0.0 ) ) * 0.45 );
        #endif

        // 3. Dark-field obsidian Beer-Lambert core absorption + restrained (~18%) spectral tint
        float normPath = clamp( chordG / orbRadius, 0.25, 2.0 );
        vec3 neutralObsidian = vec3( 0.78, 0.90, 1.0 );
        vec3 tintColor = mix( neutralObsidian, uAccentTint, clamp( uAccentStrength + uPulse * 0.14, 0.0, 0.45 ) );
        vec3 absorption = exp( -( vec3( 1.0 ) - tintColor * 0.88 ) * ( normPath * 1.45 ) );

        // Keep dark voids deep jet-obsidian (dark-field chiaroscuro contrast)
        vec3 refractedCore = ( sceneRefr * 0.85 + prismEnv * ( 0.95 + uPulse * 0.42 ) ) * absorption;

        // Grazing Fresnel rim split (delicate prism edge catches light like cut obsidian crystal)
        vec3 F = F_Schlick( material.specularColor, material.specularF90, ndv );
        float rim = pow( 1.0 - ndv, 3.0 );
        vec3 rimGlint = mix( vec3( 0.35, 0.75, 1.0 ), uAccentTint, 0.55 ) * rim * ( 0.14 + uPulse * 0.45 );

        // Replace opaque diffuse completely with physical dark-field refraction; keep crisp front specular
        totalDiffuse = ( vec3( 1.0 ) - F ) * refractedCore + rimGlint;
        totalSpecular *= ( 1.05 + uPulse * 0.25 );
      }
      `
    );
  };

  return mat;
}
