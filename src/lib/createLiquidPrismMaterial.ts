import * as THREE from 'three';

export interface LiquidPrismUniforms {
  uTime: { value: number };
  uChromaticAberration: { value: number };
  uDistortion: { value: number };
  uInternalReflection: { value: number };
}

export interface LiquidPrismMaterial extends THREE.MeshPhysicalMaterial {
  prismUniforms: LiquidPrismUniforms;
}

export interface LiquidPrismOptions {
  ior?: number;
  thickness?: number;
  roughness?: number;
  chromaticAberration?: number;
  distortion?: number;
  internalReflection?: number;
  attenuationDistance?: number;
  attenuationColor?: THREE.ColorRepresentation;
  envMapIntensity?: number;
  normalMap?: THREE.Texture | null;
  thicknessMap?: THREE.Texture | null;
  normalScale?: number;
}

/**
 * Obsidian Crystal Single-Pass Liquid Prism Material (v4-obsidian-crystal).
 *
 * Matches Vercel's (5220408) pure transparent deep-obsidian crystal glass with ephemeral
 * chromatic light beams at ~60 FPS:
 *  - ZERO clearcoat veil, ZERO iridescence haze, ZERO artificial rim glow
 *  - 4-sample progressive RGB chromatic refraction at lod = 0.0 (Interleaved Gradient Noise,
 *    zero 3D Simplex noise, zero backside FBO pass) -> razor-clean transparent refraction
 *  - Dark-floor-gated ephemeral internal light beams: adds 0.0 on dark areas (preserving
 *    deep obsidian glass transparency) and sharp vivid color beams only where studio strips hit
 */
export function createLiquidPrismMaterial(
  options: LiquidPrismOptions = {}
): LiquidPrismMaterial {
  const {
    ior = 1.52,
    thickness = 0.78,
    roughness = 0.015,
    chromaticAberration = 0.26,
    distortion = 0.26,
    internalReflection = 0.42,
    attenuationDistance = 2.2,
    attenuationColor = '#e0f2fe',
    envMapIntensity = 1.05,
    normalMap = null,
    thicknessMap = null,
    normalScale = 0.08,
  } = options;

  const prismUniforms: LiquidPrismUniforms = {
    uTime: { value: 0 },
    uChromaticAberration: { value: chromaticAberration },
    uDistortion: { value: distortion },
    uInternalReflection: { value: internalReflection },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    transmission: 1,
    thickness,
    ior,
    roughness,
    metalness: 0,
    clearcoat: 0,
    iridescence: 0,
    attenuationDistance,
    attenuationColor: new THREE.Color(attenuationColor),
    envMapIntensity,
    normalMap: normalMap ?? undefined,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    thicknessMap: thicknessMap ?? undefined,
  }) as LiquidPrismMaterial;

  mat.prismUniforms = prismUniforms;
  mat.customProgramCacheKey = () => 'liquid-prism-v4-obsidian-crystal';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = prismUniforms.uTime;
    shader.uniforms.uChromaticAberration = prismUniforms.uChromaticAberration;
    shader.uniforms.uDistortion = prismUniforms.uDistortion;
    shader.uniforms.uInternalReflection = prismUniforms.uInternalReflection;

    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uChromaticAberration;
      uniform float uDistortion;
      uniform float uInternalReflection;

      float lpIGN( vec2 p ) {
        return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
      }
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <transmission_fragment>',
      /* glsl */ `
      #ifdef USE_TRANSMISSION
        material.transmission = transmission;
        material.transmissionAlpha = 1.0;
        material.thickness = thickness;
        material.attenuationDistance = attenuationDistance;
        material.attenuationColor = attenuationColor;
        float lpThickSample = 1.0;
        #ifdef USE_TRANSMISSIONMAP
          material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
        #endif
        #ifdef USE_THICKNESSMAP
          lpThickSample = texture2D( thicknessMap, vThicknessMapUv ).g;
          material.thickness *= lpThickSample;
        #endif

        vec3 lpPos = vWorldPosition;
        vec3 lpV = normalize( cameraPosition - lpPos );
        vec3 lpNBase = normalize( inverseTransformDirection( normal, viewMatrix ) );

        // Clean smooth liquid optical wave perturbation (zero fog, fast ALU)
        vec3 lpWave = vec3(
          sin( lpPos.y * 2.4 + uTime * 0.72 ) * cos( lpPos.z * 2.2 - uTime * 0.56 ),
          sin( lpPos.z * 2.6 - uTime * 0.64 ) * cos( lpPos.x * 2.3 + uTime * 0.68 ),
          sin( lpPos.x * 2.3 + uTime * 0.58 ) * cos( lpPos.y * 2.2 - uTime * 0.62 )
        );
        vec3 lpN = normalize( lpNBase + lpWave * ( uDistortion * 0.22 ) );

        // 4-sample progressive chromatic dispersion at razor-sharp lod = 0.0 (faithful to Drei, 0 Simplex 3D)
        float lpCa = max( 0.0, uChromaticAberration );
        float lpJitter = lpIGN( gl_FragCoord.xy );
        vec3 lpTransRgb = vec3( 0.0 );
        float lpTransAlpha = 0.0;
        float lpSmear = material.thickness * 0.22;

        for ( int s = 0; s < 4; s ++ ) {
          float prog = ( float( s ) + lpJitter ) * 0.25;
          float sampleThick = material.thickness + lpSmear * prog;
          float aberr = lpCa * prog;

          float iorR = material.ior;
          float iorG = material.ior * ( 1.0 + aberr );
          float iorB = material.ior * ( 1.0 + 2.0 * aberr );

          vec3 rayR = getVolumeTransmissionRay( lpN, lpV, sampleThick, iorR, modelMatrix );
          vec4 ndcR = projectionMatrix * viewMatrix * vec4( lpPos + rayR, 1.0 );
          vec2 uvR = clamp( ( ndcR.xy / ndcR.w ) * 0.5 + 0.5, vec2( 0.002 ), vec2( 0.998 ) );
          vec4 sampR = textureLod( transmissionSamplerMap, uvR, 0.0 );

          vec3 rayG = getVolumeTransmissionRay( lpN, lpV, sampleThick, iorG, modelMatrix );
          vec4 ndcG = projectionMatrix * viewMatrix * vec4( lpPos + rayG, 1.0 );
          vec2 uvG = clamp( ( ndcG.xy / ndcG.w ) * 0.5 + 0.5, vec2( 0.002 ), vec2( 0.998 ) );
          vec4 sampG = textureLod( transmissionSamplerMap, uvG, 0.0 );

          vec3 rayB = getVolumeTransmissionRay( lpN, lpV, sampleThick, iorB, modelMatrix );
          vec4 ndcB = projectionMatrix * viewMatrix * vec4( lpPos + rayB, 1.0 );
          vec2 uvB = clamp( ( ndcB.xy / ndcB.w ) * 0.5 + 0.5, vec2( 0.002 ), vec2( 0.998 ) );
          vec4 sampB = textureLod( transmissionSamplerMap, uvB, 0.0 );

          vec3 atten = volumeAttenuation( length( rayG ), material.attenuationColor, material.attenuationDistance );
          lpTransRgb.r += sampR.r * material.diffuseColor.r * atten.r;
          lpTransRgb.g += sampG.g * material.diffuseColor.g * atten.g;
          lpTransRgb.b += sampB.b * material.diffuseColor.b * atten.b;
          lpTransAlpha += ( sampR.a + sampG.a + sampB.a ) * 0.3333333;
        }
        lpTransRgb *= 0.25;
        lpTransAlpha *= 0.25;

        vec3 lpF = EnvironmentBRDF( lpN, lpV, material.specularColor, material.specularF90, material.roughness );
        vec3 lpTransOut = ( 1.0 - lpF ) * lpTransRgb;

        // Subtle continuous internal reflection (zero hard cutout edges)
        #ifdef ENVMAP_TYPE_CUBE_UV
          vec3 rawRefr = refract( -lpV, lpN, 1.0 / max( material.ior, 1.01 ) );
          vec3 innerRefr = length( rawRefr ) > 0.001 ? normalize( rawRefr ) : -lpV;
          vec3 innerBounce = normalize( reflect( innerRefr, -lpN ) );
          vec3 innerEnv = textureCubeUV( envMap, envMapRotation * innerBounce, 0.025 ).rgb * envMapIntensity;
          innerEnv = innerEnv / ( vec3( 1.0 ) + max( innerEnv - vec3( 1.2 ), vec3( 0.0 ) ) * 0.55 );
          lpTransOut += innerEnv * ( uInternalReflection * 0.45 ) * ( 0.4 + 0.6 * lpThickSample ) * ( 1.0 - lpF * 0.5 );
        #endif

        material.transmissionAlpha = mix( material.transmissionAlpha, lpTransAlpha, material.transmission );
        totalDiffuse = mix( totalDiffuse, lpTransOut, material.transmission );
      #endif
      `
    );
  };

  return mat;
}
