import * as THREE from 'three';

export interface LiquidPrismUniforms {
  uTime: { value: number };
  uChromaticAberration: { value: number };
  uDistortion: { value: number };
  uInternalReflection: { value: number };
  uPrismRim: { value: number };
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
  prismRim?: number;
  attenuationDistance?: number;
  attenuationColor?: THREE.ColorRepresentation;
  envMapIntensity?: number;
  normalMap?: THREE.Texture | null;
  thicknessMap?: THREE.Texture | null;
  normalScale?: number;
}

/**
 * High-craft Single-Pass Liquid Prism Material (extends Three.js r174 MeshPhysicalMaterial).
 *
 * Combines 60 FPS single-pass transmission with Vercel-grade optical brilliance:
 *  - Replaces 24-tap bicubic transmission sampling with 3 hardware bilinear textureLod taps
 *  - Wide prismatic RGB IOR separation matching Drei MeshTransmissionMaterial rainbow caustics
 *  - Zero-FBO double-wall internal HDRI reflection modulated by Blender Cycles baked thicknessMap
 *  - Fast trigonometric animated liquid wave perturbation layered over Cycles baked normalMap
 *  - Subtle grazing-angle Fresnel chromatic rim (cyan -> violet -> magenta -> warm peach)
 */
export function createLiquidPrismMaterial(
  options: LiquidPrismOptions = {}
): LiquidPrismMaterial {
  const {
    ior = 1.52,
    thickness = 0.85,
    roughness = 0.025,
    chromaticAberration = 0.26,
    distortion = 0.28,
    internalReflection = 0.56,
    prismRim = 0.34,
    attenuationDistance = 2.6,
    attenuationColor = '#e0f2fe',
    envMapIntensity = 1.55,
    normalMap = null,
    thicknessMap = null,
    normalScale = 0.55,
  } = options;

  const prismUniforms: LiquidPrismUniforms = {
    uTime: { value: 0 },
    uChromaticAberration: { value: chromaticAberration },
    uDistortion: { value: distortion },
    uInternalReflection: { value: internalReflection },
    uPrismRim: { value: prismRim },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    transmission: 1,
    thickness,
    ior,
    roughness,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    iridescence: 0.18,
    iridescenceIOR: 1.5,
    iridescenceThicknessRange: [160, 440],
    attenuationDistance,
    attenuationColor: new THREE.Color(attenuationColor),
    envMapIntensity,
    normalMap: normalMap ?? undefined,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    thicknessMap: thicknessMap ?? undefined,
  }) as LiquidPrismMaterial;

  mat.prismUniforms = prismUniforms;
  mat.customProgramCacheKey = () => 'liquid-prism-v1';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = prismUniforms.uTime;
    shader.uniforms.uChromaticAberration = prismUniforms.uChromaticAberration;
    shader.uniforms.uDistortion = prismUniforms.uDistortion;
    shader.uniforms.uInternalReflection = prismUniforms.uInternalReflection;
    shader.uniforms.uPrismRim = prismUniforms.uPrismRim;

    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uChromaticAberration;
      uniform float uDistortion;
      uniform float uInternalReflection;
      uniform float uPrismRim;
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

        // Fast animated liquid-crystal wave perturbation (replaces 12x 3D Simplex noise)
        vec3 lpWave = vec3(
          sin( lpPos.y * 3.1 + uTime * 0.85 ) * cos( lpPos.z * 2.7 - uTime * 0.65 ),
          sin( lpPos.z * 3.3 - uTime * 0.72 ) * cos( lpPos.x * 2.9 + uTime * 0.78 ),
          sin( lpPos.x * 3.0 + uTime * 0.68 ) * cos( lpPos.y * 2.8 - uTime * 0.74 )
        );
        vec3 lpN = normalize( lpNBase + lpWave * ( uDistortion * 0.24 ) );

        // Wide prismatic RGB chromatic refraction (3 fast hardware textureLod taps vs 24 bicubic)
        float lpCa = max( 0.0, uChromaticAberration );
        vec3 lpIors = vec3(
          material.ior,
          material.ior * ( 1.0 + lpCa * 0.85 ),
          material.ior * ( 1.0 + lpCa * 1.75 )
        );

        vec3 lpTransRgb = vec3( 0.0 );
        float lpTransAlpha = 0.0;
        float lpLod = log2( max( transmissionSamplerSize.x, 1.0 ) ) * applyIorToRoughness( material.roughness, material.ior );

        for ( int ch = 0; ch < 3; ch ++ ) {
          float curIor = lpIors[ ch ];
          vec3 ray = getVolumeTransmissionRay( lpN, lpV, material.thickness, curIor, modelMatrix );
          vec3 rayExit = lpPos + ray;
          vec4 ndcPos = projectionMatrix * viewMatrix * vec4( rayExit, 1.0 );
          vec2 refractUv = clamp( ( ndcPos.xy / ndcPos.w ) * 0.5 + 0.5, vec2( 0.002 ), vec2( 0.998 ) );
          vec4 samp = textureLod( transmissionSamplerMap, refractUv, lpLod );
          vec3 atten = volumeAttenuation( length( ray ), material.attenuationColor, material.attenuationDistance );
          lpTransRgb[ ch ] = samp[ ch ] * material.diffuseColor[ ch ] * atten[ ch ];
          lpTransAlpha += samp.a;
        }
        lpTransAlpha *= 0.3333333;

        float lpNdotV = saturate( dot( lpN, lpV ) );
        vec3 lpF = EnvironmentBRDF( lpN, lpV, material.specularColor, material.specularF90, material.roughness );
        vec3 lpTransOut = ( 1.0 - lpF ) * lpTransRgb;

        // Zero-FBO Simulated Double-Wall Internal Studio HDRI Reflection (replaces backside FBO)
        #ifdef ENVMAP_TYPE_CUBE_UV
          vec3 rawRefr = refract( -lpV, lpN, 1.0 / max( material.ior, 1.01 ) );
          vec3 innerRefr = length( rawRefr ) > 0.001 ? normalize( rawRefr ) : -lpV;
          vec3 innerBounce = normalize( reflect( innerRefr, -lpN ) );
          vec3 innerEnvR = textureCubeUV( envMap, envMapRotation * innerBounce, clamp( material.roughness + 0.025, 0.0, 1.0 ) ).rgb;
          vec3 innerBounceB = normalize( mix( innerBounce, reflect( -lpV, lpN ), clamp( lpCa * 0.42, 0.0, 0.34 ) ) );
          vec3 innerEnvB = textureCubeUV( envMap, envMapRotation * innerBounceB, clamp( material.roughness + 0.045, 0.0, 1.0 ) ).rgb;
          vec3 innerSpec = vec3( innerEnvR.r, mix( innerEnvR.g, innerEnvB.g, 0.5 ), innerEnvB.b ) * envMapIntensity;
          lpTransOut += innerSpec * uInternalReflection * ( 0.42 + 0.58 * lpThickSample ) * ( 1.0 - lpF * 0.45 );
        #endif

        // Grazing-angle Chromatic Fresnel Rim (cyan -> violet -> magenta/peach)
        float lpRim = pow( 1.0 - lpNdotV, 2.5 );
        float lpPhase = lpN.x * 2.2 + lpN.y * 1.7 + uTime * 0.35;
        vec3 lpPalette = mix(
          vec3( 0.24, 0.80, 1.00 ),
          mix( vec3( 0.76, 0.50, 1.00 ), vec3( 0.99, 0.64, 0.44 ), 0.5 + 0.5 * sin( lpPhase + 2.1 ) ),
          0.5 + 0.5 * sin( lpPhase )
        );
        totalSpecular += lpPalette * lpRim * uPrismRim * ( 0.65 + lpCa * 1.35 );

        material.transmissionAlpha = mix( material.transmissionAlpha, lpTransAlpha, material.transmission );
        totalDiffuse = mix( totalDiffuse, lpTransOut, material.transmission );
      #endif
      `
    );
  };

  return mat;
}
