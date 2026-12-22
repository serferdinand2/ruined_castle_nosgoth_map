/*
 * look.js: how the castle preview looks. Sky, moon, fog, light, textures and props.
 *
 * Plain script for three.js r128 (global THREE). Defines window.CastleLook with five functions:
 *   init(ctx)                       sky, fog, global lights, renderer settings
 *   material(kind, surface, item)   a material for a piece of the engine's geometry
 *   dress(ctx)                      torches, props, particles, placed from the layout data only
 *   update(dt, t, camera)           every frame
 *   setPlain(on)                    plain colour view on or off
 *
 * Everything is drawn in code and seeded, so the castle looks the same every time. Nothing is fetched.
 * Coordinates: layout (x east, y north, z up) becomes three.js (x, z, -y). 1 unit = 1 metre.
 */
(function () {
  'use strict';

  var T = null;              // THREE
  var CTX = null;            // ctx given to init
  var AN = null;             // layout analysis
  var plainOn = false;
  var GROUP = null;          // everything dress() adds
  var SAVED = null;          // renderer / light settings of the mood view

  // ---------------------------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------------------------
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hh(a, b) {
    var h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(((b | 0) + 0x632be5ab) | 0, 0xc2b2ae35);
    h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2d); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function hashStr(s) {
    var h = 2166136261;
    s = String(s);
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(a, b, v) { var t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ---------------------------------------------------------------------------------------------
  // Tileable noise fields (n x n Float32Array, values 0..1)
  // ---------------------------------------------------------------------------------------------
  function noise2(n, cx, cy, R) {
    var lat = new Float32Array(cx * cy), i, x, y;
    for (i = 0; i < lat.length; i++) lat[i] = R();
    var out = new Float32Array(n * n);
    var X0 = new Int32Array(n), X1 = new Int32Array(n), FX = new Float32Array(n);
    for (x = 0; x < n; x++) {
      var gx = x * cx / n, ix = Math.floor(gx), f = gx - ix;
      X0[x] = ix % cx; X1[x] = (ix + 1) % cx; FX[x] = f * f * (3 - 2 * f);
    }
    for (y = 0; y < n; y++) {
      var gy = y * cy / n, iy = Math.floor(gy), fy = gy - iy;
      fy = fy * fy * (3 - 2 * fy);
      var r0 = (iy % cy) * cx, r1 = ((iy + 1) % cy) * cx, row = y * n;
      for (x = 0; x < n; x++) {
        var a = lat[r0 + X0[x]], b = lat[r0 + X1[x]], c = lat[r1 + X0[x]], d = lat[r1 + X1[x]], fx = FX[x];
        var top = a + (b - a) * fx, bot = c + (d - c) * fx;
        out[row + x] = top + (bot - top) * fy;
      }
    }
    return out;
  }
  function fbm(n, cells, oct, R, gain) {
    gain = gain || 0.5;
    var out = new Float32Array(n * n), amp = 1, tot = 0, i;
    for (var o = 0; o < oct; o++) {
      var c = cells << o;
      if (c > n / 2) break;
      var t = noise2(n, c, c, R);
      for (i = 0; i < out.length; i++) out[i] += t[i] * amp;
      tot += amp; amp *= gain;
    }
    for (i = 0; i < out.length; i++) out[i] /= tot;
    // stretch contrast: value noise sits near 0.5
    for (i = 0; i < out.length; i++) out[i] = clamp01((out[i] - 0.5) * 1.8 + 0.5);
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  // Pixel canvas in float arrays. Row y grows with texture v (world up on walls).
  // ---------------------------------------------------------------------------------------------
  var ANISO = 4;
  function dataTex(arr, n, srgb) {
    var t = new T.DataTexture(arr, n, n, T.RGBAFormat, T.UnsignedByteType);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = ANISO;
    if (srgb) t.encoding = T.sRGBEncoding;
    t.needsUpdate = true;
    return t;
  }
  function canvasTex(cv, srgb) {
    var t = new T.CanvasTexture(cv);
    t.anisotropy = ANISO;
    if (srgb) t.encoding = T.sRGBEncoding;
    return t;
  }
  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h || w;
    return c;
  }


  // ---------------------------------------------------------------------------------------------
  // Surface pictures: {map, nmap, arm, metres, gain}. Stone, brick, wood and earth are scans (tools/prep_models.py);
  // gain makes them as dark as this place is.
  // ---------------------------------------------------------------------------------------------
  var TEX = {};
  function tex(name) {
    if (!TEX[name]) TEX[name] = GEN[name] ? GEN[name]() : window.CastleShelf && window.CastleShelf.material(name) || plainTex();
    return TEX[name];
  }
  var GEN = {};
  // without models.js every surface is one even colour
  function plainTex() {
    return { map: dataTex(new Uint8Array([255, 255, 255, 255]), 1, true), nmap: dataTex(new Uint8Array([128, 128, 255, 255]), 1, false), arm: dataTex(new Uint8Array([255, 230, 0, 255]), 1, false), metres: 1, gain: 0.08, tone: [0.08, 0.08, 0.08] };
  }

  // greyscale grime for props (multiplies vertex colours)
  GEN.grime = function () {
    var n = 256, R = mulberry(1212), a = fbm(n, 4, 5, R, 0.6), b = fbm(n, 32, 3, R, 0.5);
    var col = new Uint8Array(n * n * 4);
    for (var i = 0; i < n * n; i++) {
      var v = clamp01(0.62 + a[i] * 0.3 + (b[i] - 0.5) * 0.35) * 255;
      col[i * 4] = v; col[i * 4 + 1] = v; col[i * 4 + 2] = v; col[i * 4 + 3] = 255;
    }
    return { map: dataTex(col, n, true), metres: 1 };
  };

  // ---------------------------------------------------------------------------------------------
  // Shared uniforms and look settings
  // ---------------------------------------------------------------------------------------------
  var U = {
    time: { value: 0 },
    flash: { value: 0 },
    bolt: { value: 0 },
    flashDir: { value: null },
    wind: { value: null },
    px: { value: 500 },
    cam: { value: null },
    propMoonIn: { value: 0 },
    propAmbIn: { value: null }
  };
  // display-space colours of the dusk
  var FOG_COL = [0.205, 0.150, 0.180];
  var MIST_COL = [0.37, 0.265, 0.285];
  var FOG_DENSITY = 0.0062;
  // layout direction to the sun: south-west, just above the hills. It is the one directional light
  // (lkMoon, moonIn and MOON below are that light; the pale disc of the moon only hangs in the sky).
  var SUN_AZ = 222, SUN_EL = 11;
  var DISC_AZ = 52, DISC_EL = 38;

  var KIND = {
    // interior light of each kind: moon factor and ambient tint (multiplies the cold sky light)
    safe: { moonIn: 0.0, ambIn: [1.10, 0.76, 0.56], wallTint: [1.0, 0.9, 0.82], moss: 0.25, soot: 0.9, wet: 0.0 },
    tower: { moonIn: 1.0, ambIn: [1, 1, 1], wallTint: [1, 1, 1], moss: 0.6, soot: 0.0, wet: 0.0 },
    hall: { moonIn: 0.0, ambIn: [1.6, 1.2, 1.0], wallTint: [0.92, 0.86, 0.82], moss: 0.45, soot: 1.0, wet: 0.0 },
    open: { moonIn: 1.0, ambIn: [1, 1, 1], wallTint: [0.86, 0.9, 1.0], moss: 0.7, soot: 0.0, wet: 0.75 },
    alley: { moonIn: 0.32, ambIn: [0.5, 0.62, 0.52], wallTint: [0.8, 0.9, 0.8], moss: 1.0, soot: 0.0, wet: 1.0 },
    outside: { moonIn: 1.0, ambIn: [1, 1, 1], wallTint: [0.85, 0.88, 0.95], moss: 0.8, soot: 0.0, wet: 1.0 },
    crypt: { moonIn: 0.0, ambIn: [1.95, 2.15, 1.65], wallTint: [0.80, 0.86, 0.78], moss: 1.0, soot: 0.4, wet: 0.7 },
    link: { moonIn: 0.0, ambIn: [0.90, 0.66, 0.52], wallTint: [0.95, 0.9, 0.85], moss: 0.4, soot: 0.6, wet: 0.3 }
  };
  function kindOf(k) { return KIND[k] || KIND.open; }

  // ---------------------------------------------------------------------------------------------
  // Fog: thin distance haze plus mist that lies low over the ground and drifts. Replaces the fog
  // chunks of three.js for every material compiled afterwards (only active while scene.fog is set).
  // ---------------------------------------------------------------------------------------------
  function f3(v) { return 'vec3(' + v[0].toFixed(4) + ',' + v[1].toFixed(4) + ',' + v[2].toFixed(4) + ')'; }
  function installFog() {
    var C = T.ShaderChunk;
    if (C.lkFogInstalled) return;
    C.lkFogInstalled = 'yes';
    C.fog_pars_vertex = [
      '#ifdef USE_FOG',
      '	varying float fogDepth;',
      '	varying vec3 vFogWorld;',
      '#endif'].join('\n');
    C.fog_vertex = [
      '#ifdef USE_FOG',
      '	fogDepth = - mvPosition.z;',
      '	vFogWorld = ( vec4( mvPosition.xyz - viewMatrix[ 3 ].xyz, 0.0 ) * viewMatrix ).xyz;',
      '#endif'].join('\n');
    C.fog_pars_fragment = [
      '#ifdef USE_FOG',
      '	uniform vec3 fogColor;',
      '	varying float fogDepth;',
      '	varying vec3 vFogWorld;',
      '	uniform float uLkFogTime;',
      '	#ifdef FOG_EXP2',
      '		uniform float fogDensity;',
      '	#else',
      '		uniform float fogNear;',
      '		uniform float fogFar;',
      '	#endif',
      '#endif'].join('\n');
    C.fog_fragment = [
      '#ifdef USE_FOG',
      '	vec3 lkRay = vFogWorld - cameraPosition;',
      '	float lkDist = length( lkRay );',
      '	#ifdef FOG_EXP2',
      '		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * lkDist * lkDist );',
      '	#else',
      '		float fogFactor = smoothstep( fogNear, fogFar, lkDist );',
      '	#endif',
      '	float lkB = 0.30;',
      // below the rim and outside the castle: only the part of the view above the rim goes through the mist up here
      '	float lkOut = step( 65.0, max( abs( vFogWorld.x ), abs( vFogWorld.z ) ) );',
      '	float lkFall = lkOut * smoothstep( 0.2, - 1.5, vFogWorld.y );',
      '	vec3 lkWay = lkRay;',
      '	float lkFar = lkDist;',
      '	if ( lkFall > 0.0 ) { float lkT = mix( 1.0, clamp( cameraPosition.y / max( cameraPosition.y - vFogWorld.y, 0.01 ), 0.0, 1.0 ), lkFall ); lkRay *= lkT; lkDist *= lkT; }',
      '	float lkK = lkB * lkRay.y;',
      '	float lkI = abs( lkK ) > 0.001 ? ( 1.0 - exp( - lkK ) ) / lkK : 1.0 - 0.5 * lkK;',
      '	float lkOD = 0.05 * exp( - lkB * max( cameraPosition.y, -2.0 ) ) * lkDist * lkI;',
      '	vec2 lkP = vFogWorld.xz * 0.05 + vec2( uLkFogTime * 0.021, uLkFogTime * 0.009 );',
      '	float lkN = sin( lkP.x * 1.7 + sin( lkP.y * 1.3 + uLkFogTime * 0.05 ) ) * sin( lkP.y * 1.9 + sin( lkP.x * 0.7 ) );',
      '	lkOD *= 0.8 + 0.35 * lkN;',
      '	float lkDeep = ( 1.0 - lkOut ) * ( 1.0 - smoothstep( - 4.0, - 1.0, max( cameraPosition.y, vFogWorld.y ) ) );',
      '	lkOD = mix( lkOD, lkDist * ( 0.012 + 0.05 * exp( - 1.6 * max( vFogWorld.y + 8.0, 0.0 ) ) ) * ( 0.8 + 0.35 * lkN ), lkDeep );',
      '	float lkV = 0.11 * lkWay.y;',
      '	float lkVal = 0.16 * exp( - 0.11 * ( max( cameraPosition.y, - 56.0 ) + 60.0 ) ) * lkFar * ( abs( lkV ) > 0.001 ? ( 1.0 - exp( - lkV ) ) / lkV : 1.0 );',
      '	lkOD = max( lkOD, 0.0 ) + lkFall * lkVal * ( 0.85 + 0.3 * lkN );',
      '	float lkMist = ( 1.0 - exp( - max( lkOD, 0.0 ) ) ) * mix( 0.9, 1.0, lkFall );',
      '	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
      '	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor * ' + f3([MIST_COL[0] / FOG_COL[0], MIST_COL[1] / FOG_COL[1], MIST_COL[2] / FOG_COL[2]]) + ' * mix( vec3( 1.0 ), vec3( 0.16, 0.27, 0.20 ), lkDeep ), lkMist );',
      '#endif'].join('\n');
  }

  // ---------------------------------------------------------------------------------------------
  // Lighting patch: the moon and the cold sky light are scaled per fragment (lkMoon, lkAmb), so a
  // roofed room is not lit by a moon that has no shadows. Shared by surfaces and props.
  // ---------------------------------------------------------------------------------------------
  var LIGHTS_PATCHED = null;
  function patchedLights() {
    if (LIGHTS_PATCHED) return LIGHTS_PATCHED;
    var s = T.ShaderChunk.lights_fragment_begin;
    var a = 'getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );';
    var b = 'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometry );';
    s = s.replace(a, a + '\n\t\tdirectLight.color *= lkMoon;');
    s = s.replace(b, 'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometry ) * lkAmb;');
    LIGHTS_PATCHED = s;
    return s;
  }

  var NOISE_GLSL = [
    'float lkHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }',
    'float lkNoise( vec2 p ) { vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );',
    '	return mix( mix( lkHash( i ), lkHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( lkHash( i + vec2( 0.0, 1.0 ) ), lkHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }',
    'float lkFbm( vec2 p ) { float s = 0.0; float a = 0.5; for ( int i = 0; i < 4; i ++ ) { s += a * lkNoise( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }'
  ].join('\n');

  // ---------------------------------------------------------------------------------------------
  // Surface shader (the engine's floors, walls, ceilings, roofs, stairs, terrain)
  // ---------------------------------------------------------------------------------------------
  var MAXV = 40;
  var SURF_VERT_PARS = [
    'varying vec3 vLkW;',
    'varying vec3 vLkN;',
    'uniform mat3 uLkUv;'
  ].join('\n');
  var SURF_VERT_UV = [
    '#ifdef USE_UV',
    '	vUv = ( uLkUv * vec3( vUv, 1.0 ) ).xy;',
    '#endif'
  ].join('\n');
  var SURF_VERT_WORLD = [
    '#ifdef USE_INSTANCING',
    '	vLkW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;',
    '	vLkN = normalize( ( modelMatrix * instanceMatrix * vec4( objectNormal, 0.0 ) ).xyz );',
    '#else',
    '	vLkW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    '	vLkN = normalize( ( modelMatrix * vec4( objectNormal, 0.0 ) ).xyz );',
    '#endif'
  ].join('\n');
  var SURF_FRAG_PARS = [
    'varying vec3 vLkW;',
    'varying vec3 vLkN;',
    'uniform float uLkTime;',
    'uniform float uLkFloor;',
    'uniform float uLkTop;',
    'uniform float uLkInterior;',
    'uniform float uLkMoonIn;',
    'uniform vec3 uLkAmbIn;',
    'uniform vec4 uLkP;',
    'uniform vec3 uLkMoss;',
    '#ifdef LK_POLY',
    'uniform vec2 uLkPoly[ ' + MAXV + ' ];',
    'uniform int uLkPolyN;',
    '#endif',
    '#ifdef LK_STAIRS',
    'uniform vec3 uLkPath[ 8 ];',
    'uniform int uLkPathN;',
    'uniform float uLkHalfW;',
    '#endif',
    '#if defined( LK_CHANNELS ) || defined( LK_RUNNER )',
    'uniform vec4 uLkC;',
    'uniform vec4 uLkC2;',
    '#endif',
    'uniform float uLkFlash;',
    '#ifdef LK_UNDER',
    'uniform sampler2D uLkMap2;',
    'uniform sampler2D uLkNorm2;',
    'uniform float uLkUv2;',
    'uniform float uLkGain2;',
    'uniform float uLkRockH;',
    '#endif',
    NOISE_GLSL,
    // pale render in large stains, broken away from the brick behind it along the whole wall, so no patch repeats
    '#ifdef LK_PLASTER',
    'uniform sampler2D uLkBrick;',
    'uniform sampler2D uLkBrickN;',
    'uniform float uLkTile;',
    'uniform vec2 uLkBrickK;',
    'vec3 lkRender( vec2 uv, vec3 plaster, out float bare ) {',
    '	vec2 s = uv * uLkTile;',
    '	float f = lkFbm( s * 0.17 + 11.0 ) * 0.66 + lkFbm( s * 0.9 + 2.0 ) * 0.34 + ( lkNoise( s * 11.0 ) - 0.5 ) * 0.03;',
    '	bare = smoothstep( 0.597, 0.603, f );',
    '	vec3 b = mapTexelToLinear( texture2D( uLkBrick, s * uLkBrickK.x ) ).rgb * uLkBrickK.y * ( 0.45 + 0.55 * smoothstep( 0.60, 0.635, f ) );',
    '	plaster *= mix( vec3( 0.66, 0.63, 0.65 ), vec3( 1.12, 1.08, 1.02 ), smoothstep( 0.28, 0.72, lkFbm( s * 0.11 + 5.0 ) ) );',
    '	plaster *= 1.0 - 0.5 * smoothstep( 0.28, 0.6, lkNoise( vec2( s.x * 1.9, s.y * 0.10 ) ) * lkFbm( vec2( s.x * 0.5, s.y * 0.2 ) + 3.0 ) );',
    '	plaster *= 1.0 + 0.22 * smoothstep( 0.575, 0.597, f );',
    '	return mix( plaster, b, bare );',
    '}',
    '#endif'
  ].join('\n');

  var SURF_FRAG_ALBEDO = [
    'vec2 lkQ = vec2( vLkW.x, - vLkW.z );',
    'vec3 lkNW = normalize( vLkN ) * ( dot( vLkN, cameraPosition - vLkW ) >= 0.0 ? 1.0 : - 1.0 );',
    'float lkIn = uLkInterior;',
    'float lkAO = 1.0;',
    'float lkRough = 1.0;',
    'float lkFlat = 0.0;',
    'float lkStairW = 0.0;',
    'float lkSpec = 0.22;',
    'vec3 lkTilt = vec3( 0.0, 1.0, 0.0 );',
    'float lkEdgeD = 100.0;',
    'float lkCornerD = 100.0;',
    'float lkBare = 0.0;',
    'vec2 lkNIn = vec2( 0.0 );',
    '#ifdef LK_POLY',
    'for ( int i = 0; i < ' + (MAXV - 1) + '; i ++ ) {',
    '	if ( i >= uLkPolyN - 1 ) break;',
    '	vec2 a = uLkPoly[ i ];',
    '	vec2 b = uLkPoly[ i + 1 ];',
    '	vec2 ab = b - a;',
    '	float l2 = max( dot( ab, ab ), 1e-6 );',
    '	float t = clamp( dot( lkQ - a, ab ) / l2, 0.0, 1.0 );',
    '	float d = length( lkQ - a - ab * t );',
    '	if ( d < lkEdgeD ) { lkEdgeD = d; lkNIn = vec2( - ab.y, ab.x ) / sqrt( l2 ); }',
    '	lkCornerD = min( lkCornerD, length( lkQ - a ) );',
    '}',
    '#endif',
    '#ifdef LK_PLASTER',
    'diffuseColor.rgb = lkRender( vUv, diffuseColor.rgb, lkBare );',
    '#endif',
    '#ifdef LK_UNDER',
    '{',
    '	float lkHz = vLkW.y - uLkFloor;',
    '	lkAO *= mix( 0.45, 1.0, smoothstep( 0.0, 1.6, lkHz ) );',
    '	float lkRm = 1.0 - smoothstep( uLkRockH - 0.12, uLkRockH + 0.12, vLkW.y + ( lkFbm( vec2( vLkW.x + vLkW.z, vLkW.y ) * 0.3 ) - 0.5 ) * 1.6 );',
    '	vec4 lkT2 = mapTexelToLinear( texture2D( uLkMap2, vUv * uLkUv2 ) );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, lkT2.rgb * uLkGain2 * vec3( 0.95, 0.93, 0.9 ), lkRm );',
    '	lkFlat = - lkRm;',
    '	float lkM = ( 1.0 - smoothstep( 0.0, 2.5, lkHz ) ) * uLkP.x * smoothstep( 0.35, 0.7, lkFbm( vec2( vLkW.x + vLkW.z, vLkW.y ) * 1.3 ) );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uLkMoss, lkM );',
    '}',
    '#endif',
    '#ifdef LK_WALL',
    '{',
    '	float lkFace = 1.0;',
    '	lkIn = uLkInterior * lkFace;',
    '	float lkHz = vLkW.y - uLkFloor;',
    '	float lkLow = 1.0 - smoothstep( 0.0, 1.5, lkHz );',
    '	lkAO *= mix( 1.0, mix( 0.42, 1.0, smoothstep( 0.0, 1.2, lkHz ) ), lkFace * uLkP.w );',
    '	lkAO *= mix( 1.0, mix( 0.5, 1.0, smoothstep( 0.05, 1.1, lkCornerD ) ), lkFace * uLkP.w );',
    '	float lkM = lkLow * uLkP.x * lkFace * smoothstep( 0.3, 0.65, lkFbm( vec2( vLkW.x + vLkW.z, vLkW.y ) * 1.7 ) );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uLkMoss, lkM );',
    '	lkRough *= mix( 1.0, 0.65, lkLow * lkFace * uLkP.y );',
    '	lkSpec = mix( 0.45, 0.8, lkLow * lkFace * uLkP.y );',
    '	float lkSoot = smoothstep( uLkTop - 1.8, uLkTop, vLkW.y ) * uLkP.z * lkFace;',
    '	lkAO *= 1.0 - 0.75 * lkSoot * ( 0.55 + 0.45 * lkFbm( vec2( vLkW.x - vLkW.z, vLkW.y ) * 0.9 ) );',
    '}',
    '#endif',
    '#ifdef LK_FLOOR',
    '{',
    '	lkAO *= mix( 1.0, mix( 0.38, 1.0, smoothstep( 0.0, 1.3, lkEdgeD ) ), uLkP.w );',
    '	lkAO *= mix( 1.0, mix( 0.6, 1.0, smoothstep( 0.2, 2.0, lkCornerD ) ), uLkP.w );',
    '	float lkPud = smoothstep( 0.64, 0.71, lkFbm( lkQ * 0.33 + 3.7 ) ) * uLkP.y;',
    '	diffuseColor.rgb *= 1.0 - 0.5 * lkPud;',
    '	lkFlat = max( lkFlat, lkPud );',
    '	lkRough *= mix( 1.0, 0.1, lkPud );',
    '	lkSpec = mix( lkSpec, 1.0, lkPud );',
    '	float lkGrime = smoothstep( 0.45, 0.8, lkFbm( lkQ * 0.12 + 9.0 ) );',
    '	diffuseColor.rgb *= 1.0 - 0.25 * lkGrime;',
    '}',
    '#endif',
    '#ifdef LK_CHANNELS',
    '{',
    '	vec2 r = lkQ - uLkC.xy;',
    '	float rad = length( r );',
    '	float ang = atan( r.y, r.x ) + uLkC.z;',
    '	float sec = 0.7853982;',
    '	float a2 = mod( ang + sec * 0.5, sec ) - sec * 0.5;',
    '	float dRay = abs( sin( a2 ) ) * rad;',
    '	float wob = ( lkNoise( lkQ * 2.0 ) - 0.5 ) * 0.03;',
    '	float spoke = ( 1.0 - smoothstep( 0.08, 0.12, dRay + wob ) ) * smoothstep( uLkC.w, uLkC.w + 0.2, rad ) * smoothstep( 0.6, 0.9, lkEdgeD ) * step( abs( a2 ), 1.2 );',
    '	float gutter = ( 1.0 - smoothstep( 0.07, 0.11, abs( lkEdgeD - 0.75 ) + wob ) ) * smoothstep( 0.0, 0.0001, uLkP.w );',
    '	float ring = 1.0 - smoothstep( 0.08, 0.12, abs( rad - uLkC.w ) + wob );',
    '	float ch = max( max( spoke, gutter ), ring );',
    '	float rim = max( max( smoothstep( 0.1, 0.12, dRay + wob ) * ( 1.0 - smoothstep( 0.12, 0.2, dRay + wob ) ) * smoothstep( uLkC.w, uLkC.w + 0.2, rad ) * smoothstep( 0.6, 0.9, lkEdgeD ), 0.0 ), 0.0 );',
    '	float drain = 1.0 - smoothstep( uLkC.w - 0.14, uLkC.w - 0.1, rad );',
    '	vec2 gq = r * 5.0;',
    '	float bars = max( 1.0 - smoothstep( 0.1, 0.18, abs( fract( gq.x ) - 0.5 ) ), 1.0 - smoothstep( 0.1, 0.18, abs( fract( gq.y ) - 0.5 ) ) );',
    '	float flow = 0.7 + 0.3 * sin( rad * 5.0 + uLkTime * 1.4 + lkNoise( lkQ * 3.0 ) * 4.0 );',
    '	vec3 blood = vec3( 0.045, 0.0015, 0.0015 ) * flow;',
    '	float pool = smoothstep( 0.56, 0.64, lkFbm( lkQ * 0.5 + 11.0 ) ) * ( 1.0 - smoothstep( uLkC.w + 1.0, uLkC.w + 8.0, rad ) );',
    '	pool = max( pool, smoothstep( 0.72, 0.78, lkFbm( lkQ * 0.4 + 31.0 ) ) );',
    '	float b = max( ch, pool * 0.92 );',
    '	diffuseColor.rgb *= 1.0 - 0.55 * rim;',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, blood, b );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.002, 0.0, 0.0 ), vec3( 0.03, 0.027, 0.025 ), bars ), drain );',
    '	lkRough = mix( lkRough, 0.06, b * ( 1.0 - drain ) );',
    '	lkRough = mix( lkRough, mix( 4.0, 1.2, bars ), drain );',
    '	lkFlat = max( max( lkFlat, b ), drain );',
    '	lkSpec = mix( lkSpec, 1.0, b * ( 1.0 - drain ) );',
    '}',
    '#endif',
    '#ifdef LK_RUNNER',
    '{',
    '	vec2 r = lkQ - uLkC.xy;',
    '	vec2 lc = vec2( dot( r, uLkC.zw ), dot( r, vec2( - uLkC.w, uLkC.z ) ) );',
    '	float wob = ( lkNoise( lkQ * 3.0 ) - 0.5 ) * 0.07;',
    '	float inR = ( 1.0 - smoothstep( uLkC2.x - 0.05, uLkC2.x, abs( lc.x ) + wob ) ) * ( 1.0 - smoothstep( uLkC2.y - 0.03, uLkC2.y, abs( lc.y ) + wob ) );',
    '	inR *= 1.0 - smoothstep( 0.68, 0.72, lkFbm( lkQ * 0.8 + 5.0 ) );',
    '	float border = smoothstep( uLkC2.y - 0.3, uLkC2.y - 0.26, abs( lc.y ) ) * ( 1.0 - smoothstep( uLkC2.y - 0.16, uLkC2.y - 0.12, abs( lc.y ) ) );',
    '	vec3 rug = mix( vec3( 0.085, 0.006, 0.008 ), vec3( 0.13, 0.08, 0.025 ), border );',
    '	rug *= 0.7 + 0.45 * lkNoise( lc * vec2( 5.0, 55.0 ) );',
    '	rug *= 1.0 - 0.55 * smoothstep( 0.55, 0.72, lkFbm( lkQ * 0.45 + 2.0 ) );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, rug, inR );',
    '	lkRough = mix( lkRough, 1.0, inR );',
    '	lkFlat = max( lkFlat, inR * 0.85 );',
    '}',
    '#endif',
    '#ifdef LK_STAIRS',
    '{',
    '	float bd = 1e9; float sA = 0.0; float sL = 1.0; float rise = 0.0; vec2 dir = vec2( 1.0, 0.0 );',
    '	for ( int i = 0; i < 7; i ++ ) {',
    '		if ( i + 1 >= uLkPathN ) break;',
    '		vec3 a = uLkPath[ i ]; vec3 b = uLkPath[ i + 1 ];',
    '		vec2 ab = b.xy - a.xy; float l = max( length( ab ), 1e-4 );',
    '		float t = clamp( dot( lkQ - a.xy, ab ) / ( l * l ), 0.0, 1.0 );',
    '		float d = length( lkQ - a.xy - ab * t );',
    '		if ( d < bd ) { bd = d; sA = t * l; sL = l; rise = b.z - a.z; dir = ab / l; }',
    '	}',
    // drawn steps only on a smooth ramp; real treads and risers keep their own shape
    '	float ramp = smoothstep( 0.35, 0.6, abs( lkNW.y ) ) * ( 1.0 - smoothstep( 0.975, 0.995, abs( lkNW.y ) ) );',
    '	lkAO *= mix( 0.72, 1.0, smoothstep( 0.2, 0.5, abs( lkNW.y ) ) );',
    '	if ( abs( rise ) > 0.25 ) {',
    '		float nS = max( 1.0, floor( abs( rise ) / 0.19 + 0.5 ) );',
    '		float run = sL / nS;',
    '		float ph = fract( sA / run );',
    '		if ( rise < 0.0 ) ph = 1.0 - ph;',
    '		vec2 upDir = rise > 0.0 ? dir : - dir;',
    '		float riser = smoothstep( 0.78, 0.82, ph );',
    '		float nose = smoothstep( 0.0, 0.02, ph ) * ( 1.0 - smoothstep( 0.05, 0.09, ph ) );',
    '		lkAO *= mix( 1.0, 0.5, riser * ramp );',
    '		diffuseColor.rgb *= 1.0 + 0.6 * nose * ramp;',
    '		lkTilt = normalize( mix( vec3( 0.0, 1.0, 0.0 ), vec3( - upDir.x, 0.0, upDir.y ), riser ) );',
    '		lkStairW = ramp;',
    '	}',
    '	lkAO *= mix( 0.55, 1.0, smoothstep( 0.0, 0.4, uLkHalfW - bd ) );',
    '}',
    '#endif',
    '#ifdef LK_TERRAIN',
    '{',
    '	vec2 uv2 = mat2( 0.8, - 0.6, 0.6, 0.8 ) * vUv * 0.41 + vec2( 0.37, 0.71 );',
    '	vec4 t2 = mapTexelToLinear( texture2D( map, uv2 ) );',
    '	float m = smoothstep( 0.35, 0.65, lkFbm( lkQ * 0.04 ) );',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, t2.rgb * diffuse, m * 0.65 );',
    '	diffuseColor.rgb *= 0.65 + 0.6 * lkFbm( lkQ * 0.011 + 7.0 );',
    '}',
    '#endif',
    'diffuseColor.rgb *= lkAO;',
    'float lkMoon = mix( 1.0, uLkMoonIn, lkIn );',
    'vec3 lkAmb = mix( vec3( 1.0 ), uLkAmbIn, lkIn );'
  ].join('\n');

  // walls have no thickness and their winding is not ours: always shade the side that faces the camera
  var SURF_FRAG_FACE = [
    'faceDirection = dot( vNormal, vViewPosition ) >= 0.0 ? 1.0 : - 1.0;',
    'normal = normalize( vNormal ) * faceDirection;',
    'vec3 lkGeoN = normal;'
  ].join('\n');
  // no shadow maps: at least a face turned away from the moon gets none of it, whatever its bumps say
  var SURF_FRAG_SELFSHADOW = [
    '#if NUM_DIR_LIGHTS > 0',
    'lkMoon *= smoothstep( - 0.02, 0.16, dot( lkGeoN, directionalLights[ 0 ].direction ) );',
    '#endif',
    // wet and smooth outdoors: a dim sheen of the night sky (there is no environment map)
    '{',
    '	float lkWetT = 1.0 - smoothstep( 0.08, 0.4, roughnessFactor );',
    '	float lkFr = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 4.0 );',
    '	totalEmissiveRadiance += lkWetT * lkMoon * ( 0.12 + 0.88 * lkFr ) * vec3( 0.075, 0.05, 0.062 ) * ( 1.0 + 2.0 * uLkFlash );',
    '}',
    ''
  ].join('\n');
  // plaster has no joints to keep straight: the same picture lies over it a second time, turned and
  // larger, and patches of the two take turns, so that no crack comes back at even steps
  var PLASTER_MAP = [
    '#ifdef LK_PLASTER',
    '	vec2 lkUv2 = vUv.yx * 0.71 + vec2( 0.37, 0.19 );',
    '	float lkTurn = smoothstep( 0.44, 0.56, lkNoise( vUv * uLkTile * 0.6 + 31.0 ) );',
    '	diffuseColor *= mapTexelToLinear( mix( texture2D( map, vUv ), texture2D( map, lkUv2 ), lkTurn ) );',
    '#else',
    '#include <map_fragment>',
    '#endif'
  ].join('\n');
  var PLASTER_ROUGH = [
    '#if defined( LK_PLASTER ) && defined( USE_ROUGHNESSMAP )',
    '	vec4 texelRoughness = mix( texture2D( roughnessMap, vUv ), texture2D( roughnessMap, lkUv2 ), lkTurn );',
    '	float roughnessFactor = roughness * texelRoughness.g;',
    '#else',
    '#include <roughnessmap_fragment>',
    '#endif'
  ].join('\n');
  var PLASTER_NORMAL = [
    '#ifdef LK_PLASTER',
    '	vec3 mapN = mix( texture2D( normalMap, vUv ).xyz, texture2D( normalMap, lkUv2 ).yxz, lkTurn ) * 2.0 - 1.0;',
    '	mapN.xy *= normalScale;',
    '	normal = perturbNormal2Arb( - vViewPosition, normal, mapN, faceDirection );',
    '#else',
    '#include <normal_fragment_maps>',
    '#endif'
  ].join('\n');
  var SURF_FRAG_NORMAL = [
    '#ifdef LK_UNDER',
    '{',
    '	vec4 lkN2 = texture2D( uLkNorm2, vUv * uLkUv2 );',
    '	vec3 lkNr = perturbNormal2Arb( - vViewPosition, normalize( vNormal ) * faceDirection, lkN2.xyz * 2.0 - 1.0, faceDirection );',
    '	normal = normalize( mix( normal, lkNr, - lkFlat ) );',
    '	roughnessFactor = mix( roughnessFactor, 0.92, - lkFlat );',
    '	lkFlat = 0.0;',
    '}',
    '#endif',
    '#ifdef LK_PLASTER',
    'if ( lkBare > 0.01 ) {',
    '	vec3 lkNb = perturbNormal2Arb( - vViewPosition, normalize( vNormal ) * faceDirection, texture2D( uLkBrickN, vUv * uLkTile * uLkBrickK.x ).xyz * 2.0 - 1.0, faceDirection );',
    '	normal = normalize( mix( normal, lkNb, lkBare ) );',
    '}',
    '#endif',
    'roughnessFactor = clamp( roughnessFactor * lkRough, 0.04, 1.0 );',
    'if ( lkFlat > 0.0 ) normal = normalize( mix( normal, normalize( vNormal ) * faceDirection, lkFlat * 0.92 ) );',
    'if ( lkStairW > 0.0 ) normal = normalize( mix( normal, normalize( ( viewMatrix * vec4( lkTilt, 0.0 ) ).xyz ), 0.85 * lkStairW ) );'
  ].join('\n');

  // the arm picture also says how dark it is between stones
  var SHADE_IN_JOINTS = '#ifdef USE_ROUGHNESSMAP\n\tdiffuseColor.rgb *= texelRoughness.r;\n#endif';
  function surfaceOBC(shader) {
    var lk = this.userData.lk;
    for (var k in lk) shader.uniforms[k] = lk[k];
    shader.uniforms.uLkTime = U.time;
    shader.uniforms.uLkFogTime = U.time;
    shader.uniforms.uLkFlash = U.flash;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SURF_VERT_PARS)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + SURF_VERT_UV)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + SURF_VERT_WORLD);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SURF_FRAG_PARS)
      .replace('#include <map_fragment>', PLASTER_MAP + '\n' + SURF_FRAG_ALBEDO)
      .replace('#include <roughnessmap_fragment>', PLASTER_ROUGH + '\n' + SHADE_IN_JOINTS)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + SURF_FRAG_FACE)
      .replace('#include <normal_fragment_maps>', PLASTER_NORMAL + '\n' + SURF_FRAG_NORMAL)
      .replace('#include <lights_fragment_begin>', 'material.specularColor *= lkSpec;\n' + SURF_FRAG_SELFSHADOW + patchedLights())
      // grazing moon glints on wet ground stay silver, not paint-white
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' +
        'reflectedLight.directSpecular *= 0.8 / ( 1.0 + 1.2 * dot( reflectedLight.directSpecular, vec3( 0.333 ) ) );');
  }

  function uvMatrix(metres, angle, ox, oy) {
    var s = 1 / metres, c = Math.cos(angle || 0) * s, n = Math.sin(angle || 0) * s;
    var m = new T.Matrix3();
    m.set(c, -n, ox || 0, n, c, oy || 0, 0, 0, 1);
    return m;
  }

  // o: {tex, color, feature: 'wall'|'floor'|'under'|null, interior, moonIn, ambIn, P:[moss,wet,soot,ao],
  //     floor, top, poly, path, halfW, channels, runner, angle, rockH, extraDefines}
  function makeSurface(o) {
    var tx = tex(o.tex);
    var m = new T.MeshStandardMaterial({
      map: tx.map, normalMap: tx.nmap, roughnessMap: o.tex === 'smooth' ? null : tx.arm, color: new T.Color(o.color[0] * tx.gain, o.color[1] * tx.gain, o.color[2] * tx.gain),
      roughness: 1, metalness: 0, side: T.DoubleSide
    });
    var bump = o.bump || (o.tex === 'plaster' ? 0.8 : o.tex === 'smooth' ? 0.35 : 1);
    m.normalScale.set(bump, bump);
    var defs = {};
    if (o.feature === 'wall') defs.LK_WALL = 1;
    if (o.feature === 'floor') defs.LK_FLOOR = 1;
    if (o.feature === 'under') defs.LK_UNDER = 1;
    if (o.feature === 'stairs') defs.LK_STAIRS = 1;
    if (o.feature === 'terrain') defs.LK_TERRAIN = 1;
    if (o.channels) defs.LK_CHANNELS = 1;
    if (o.runner) defs.LK_RUNNER = 1;
    var render = o.tex === 'plaster' || o.tex === 'smooth';
    if (render) defs.LK_PLASTER = 1;
    var lk = {
      uLkUv: { value: uvMatrix(tx.metres, (o.angle || 0) + (tx.angle || 0), o.ox || 0, o.oy || 0) },
      uLkFloor: { value: o.floor || 0 },
      uLkTop: { value: o.top || 0 },
      uLkInterior: { value: o.interior || 0 },
      uLkMoonIn: { value: o.moonIn === undefined ? 1 : o.moonIn },
      uLkAmbIn: { value: new T.Vector3().fromArray(o.ambIn || [1, 1, 1]) },
      uLkP: { value: new T.Vector4().fromArray(o.P || [0, 0, 0, 0]) },
      uLkMoss: { value: new T.Vector3().fromArray(o.moss || [0.55, 0.72, 0.42]) }
    };
    var poly = o.poly;
    if (poly && poly.length >= 3 && poly.length < MAXV) {
      defs.LK_POLY = 1;
      var arr = [];
      for (var i = 0; i < MAXV; i++) {
        var p = poly[i < poly.length ? i : (i === poly.length ? 0 : poly.length - 1)];
        arr.push(new T.Vector2(p[0], p[1]));
      }
      lk.uLkPoly = { value: arr };
      lk.uLkPolyN = { value: poly.length + 1 };
    }
    if (o.feature === 'stairs') {
      var pa = [], pts = o.path || [];
      for (var j = 0; j < 8; j++) { var q = pts[Math.min(j, pts.length - 1)] || [0, 0, 0]; pa.push(new T.Vector3(q[0], q[1], q[2])); }
      lk.uLkPath = { value: pa };
      lk.uLkPathN = { value: Math.min(8, pts.length) };
      lk.uLkHalfW = { value: o.halfW || 1 };
    }
    if (o.channels || o.runner) {
      lk.uLkC = { value: new T.Vector4().fromArray(o.channels || o.runner) };
      lk.uLkC2 = { value: new T.Vector4().fromArray(o.runner2 || [0, 0, 0, 0]) };
    }
    if (o.feature === 'under') {
      var rk = tex('rock');
      lk.uLkMap2 = { value: rk.map };
      lk.uLkNorm2 = { value: rk.nmap };
      lk.uLkUv2 = { value: tx.metres / rk.metres };
      lk.uLkGain2 = { value: rk.gain };
      lk.uLkRockH = { value: o.rockH === undefined ? 4.5 : o.rockH };
    }
    if (render) {
      var bk = tex('brick');
      lk.uLkBrick = { value: bk.map };
      lk.uLkBrickN = { value: bk.nmap };
      lk.uLkTile = { value: tx.metres };
      lk.uLkBrickK = { value: new T.Vector2(1 / bk.metres, bk.gain) };
    }
    m.defines = defs;
    m.userData.lk = lk;
    m.onBeforeCompile = surfaceOBC;
    return m;
  }

  // ---------------------------------------------------------------------------------------------
  // Prop shader patch: fog drift, interior light by attribute aLkIn (0 outside .. 1 inside),
  // banner sway (LK_SWAY), wing flap (LK_FLAP)
  // ---------------------------------------------------------------------------------------------
  var PROP_VERT_PARS = [
    'attribute float aLkIn;',
    'attribute float aLkVar;',
    'varying float vLkIn;',
    'varying vec3 vLkP;',
    'uniform float uLkTime;',
    'uniform vec2 uLkWind;'
  ].join('\n');
  var PROP_VERT_BEGIN = [
    'vLkIn = aLkIn;',
    '#ifdef USE_INSTANCING',
    '	vLkP = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;',
    '	float lkPh = instanceMatrix[ 3 ].x * 1.7 + instanceMatrix[ 3 ].z * 2.3 + instanceMatrix[ 3 ].y * 0.7;',
    '#else',
    '	vLkP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    '	float lkPh = 0.0;',
    '#endif',
    '#ifdef LK_SWAY',
    '{',
    '	float hang = max( - position.y, 0.0 );',
    '	float amp = mix( 0.05, 0.22, aLkIn < 0.5 ? 1.0 : 0.0 ) + length( uLkWind ) * 0.04;',
    '	float s1 = sin( uLkTime * 1.6 + lkPh + hang * 1.4 );',
    '	float s2 = sin( uLkTime * 2.7 + lkPh * 1.3 + position.x * 3.0 + hang * 2.2 );',
    '	transformed.z += ( 0.5 + 0.5 * s1 ) * amp * hang * hang * 0.6 + s2 * 0.03 * hang;',
    '	transformed.x += sin( uLkTime * 1.1 + lkPh ) * amp * 0.25 * hang * hang;',
    '}',
    '#endif',
    '#ifdef LK_FLAP',
    '{',
    '	float side = sign( transformed.x );',
    '	float rr = abs( transformed.x );',
    '	float fl = sin( uLkTime * 15.0 + lkPh * 3.0 ) * 0.85 + 0.15;',
    '	transformed.x = side * rr * cos( fl );',
    '	transformed.y += rr * sin( fl );',
    '}',
    '#endif'
  ].join('\n');
  var PROP_FRAG_PARS = [
    'varying float vLkIn;',
    'varying vec3 vLkP;',
    'uniform float uLkMoonIn;',
    'uniform vec3 uLkAmbIn;',
    '#ifdef LK_WEATHER',
    NOISE_GLSL,
    '#endif'
  ].join('\n');
  // old carved stone: rain streaks, blotches, dirt in patches; where it is in the world decides, so no two look alike
  var PROP_FRAG_WEATHER = [
    '#ifdef LK_WEATHER',
    '{',
    '	vec2 q = vec2( vLkP.x + vLkP.z * 0.83, vLkP.y );',
    '	float k = 1.0 - 0.5 * smoothstep( 0.45, 0.72, lkFbm( q * vec2( 5.5, 0.6 ) ) );',
    '	k *= 0.66 + 0.62 * lkNoise( q * 1.4 + 7.0 );',
    '	k *= 0.8 + 0.4 * lkFbm( q * 14.0 + vLkP.x * 9.0 );',
    '	diffuseColor.rgb *= k;',
    '	diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.5, 0.58, 0.5 ), 0.75 * smoothstep( 0.52, 0.68, lkFbm( q * 0.8 + 19.0 ) ) );',
    '}',
    '#endif'
  ].join('\n');
  var PROP_FRAG_LIGHT = [
    'float lkMoon = mix( 1.0, uLkMoonIn, vLkIn );',
    'vec3 lkAmb = mix( vec3( 1.0 ), vLkP.y < - 0.6 ? vec3( 1.6, 1.75, 1.35 ) : uLkAmbIn, vLkIn );'
  ].join('\n');

  function propOBC(shader) {
    shader.uniforms.uLkTime = U.time;
    shader.uniforms.uLkFogTime = U.time;
    shader.uniforms.uLkWind = U.wind;
    shader.uniforms.uLkMoonIn = U.propMoonIn;
    shader.uniforms.uLkAmbIn = U.propAmbIn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + PROP_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PROP_VERT_BEGIN)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#if defined( LK_VAR ) && defined( USE_UV )\n\tvUv.x = vUv.x * 0.5 + aLkVar * 0.5;\n#endif');
    if (shader.fragmentShader.indexOf('#include <lights_fragment_begin>') >= 0) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PROP_FRAG_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + PROP_FRAG_WEATHER)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + SHADE_IN_JOINTS)
        .replace('#include <lights_fragment_begin>', PROP_FRAG_LIGHT + '\n' + patchedLights());
    }
  }
  function propMat(o) {
    var m = new T.MeshStandardMaterial({
      color: o.color ? new T.Color(o.color[0], o.color[1], o.color[2]) : new T.Color(1, 1, 1),
      roughness: o.roughness === undefined ? 0.85 : o.roughness,
      metalness: o.metalness || 0,
      vertexColors: !!o.vertexColors,
      map: o.map === undefined ? tex('grime').map : o.map,
      side: T.DoubleSide,
      transparent: !!o.transparent,
      alphaTest: o.alphaTest || 0,
      depthWrite: o.depthWrite === undefined ? true : o.depthWrite
    });
    if (o.emissive) m.emissive = new T.Color(o.emissive[0], o.emissive[1], o.emissive[2]);
    if (o.normalMap) m.normalMap = o.normalMap;
    if (o.arm) m.roughnessMap = o.arm;
    if (o.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
    var defs = {};
    if (o.sway) defs.LK_SWAY = 1;
    if (o.flap) defs.LK_FLAP = 1;
    if (o.variant) defs.LK_VAR = 1;
    if (o.weather) defs.LK_WEATHER = 1;
    m.defines = defs;
    m.onBeforeCompile = propOBC;
    return m;
  }
  // a scan times the colours of the vertices, or times one colour
  function scanMat(name, o) {
    var x = tex(name), c = (o && o.color) || [1, 1, 1];
    return propMat(Object.assign({ vertexColors: true }, o, { map: x.map, normalMap: x.nmap, arm: x.arm, weather: name !== 'timber', roughness: 1, color: [c[0] * x.gain, c[1] * x.gain, c[2] * x.gain] }));
  }
  function basicMat(o) {
    var m = new T.MeshBasicMaterial({
      color: new T.Color(o.color[0], o.color[1], o.color[2]),
      map: o.map || null, side: T.DoubleSide, transparent: !!o.transparent,
      alphaTest: o.alphaTest || 0, depthWrite: o.depthWrite === undefined ? true : o.depthWrite,
      blending: o.additive ? T.AdditiveBlending : T.NormalBlending,
      toneMapped: o.toneMapped === undefined ? true : o.toneMapped,
      fog: o.fog === undefined ? true : o.fog
    });
    m.onBeforeCompile = propOBC;
    return m;
  }

  // ---------------------------------------------------------------------------------------------
  // Layout analysis: edges, openings, corners, roles
  // ---------------------------------------------------------------------------------------------
  function signedArea(p) {
    var a = 0;
    for (var i = 0; i < p.length; i++) { var q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
    return a / 2;
  }
  function ccw(p) { p = p.map(function (v) { return [+v[0], +v[1]]; }); return signedArea(p) < 0 ? p.reverse() : p; }
  function dedupe(path) {
    var out = [];
    for (var i = 0; i < path.length; i++) {
      var p = path[i];
      if (out.length) { var q = out[out.length - 1]; if (Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6) continue; }
      out.push(p);
    }
    return out;
  }
  // outline of a path of given width: mitre corners, flat ends
  function outline(path, w) {
    path = dedupe(path);
    var h = w / 2, n = path.length, L = [], Rt = [];
    if (n < 2) return null;
    function nrm(a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }
    for (var i = 0; i < n; i++) {
      var v;
      if (i === 0) v = nrm(path[0], path[1]);
      else if (i === n - 1) v = nrm(path[n - 2], path[n - 1]);
      else {
        var a = nrm(path[i - 1], path[i]), b = nrm(path[i], path[i + 1]);
        var mx = a[0] + b[0], my = a[1] + b[1], ml = Math.hypot(mx, my) || 1;
        mx /= ml; my /= ml;
        var k = 1 / Math.max(0.3, mx * a[0] + my * a[1]);
        v = [mx * k, my * k];
      }
      L.push([path[i][0] + v[0] * h, path[i][1] + v[1] * h]);
      Rt.push([path[i][0] - v[0] * h, path[i][1] - v[1] * h]);
    }
    return ccw(Rt.concat(L.reverse()));
  }
  function inPoly(p, x, y) {
    var c = false;
    for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
      var a = p[i], b = p[j];
      if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) c = !c;
    }
    return c;
  }
  function segDist(ax, ay, bx, by, x, y) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    var t = clamp01(((x - ax) * dx + (y - ay) * dy) / l2);
    var px = ax + dx * t - x, py = ay + dy * t - y;
    return { d: Math.sqrt(px * px + py * py), t: t };
  }
  function polyEdgeDist(p, x, y) {
    var best = 1e9;
    for (var i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; best = Math.min(best, segDist(a[0], a[1], b[0], b[1], x, y).d); }
    return best;
  }
  function nearPoly(p, x, y, margin) { return inPoly(p, x, y) || (margin > 0 && polyEdgeDist(p, x, y) < margin); }
  // plan distance from a point to a link's centre line, and the z of the line there
  function linkDist(L, x, y) {
    var best = { d: 1e9, z: 0 }, pts = L.pts;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], r = segDist(a[0], a[1], b[0], b[1], x, y);
      if (r.d < best.d) { best.d = r.d; best.z = a[2] + (b[2] - a[2]) * r.t; }
    }
    return best;
  }

  function roleOf(A) {
    if (A.kind === 'outside' || A.kind === 'hall' || A.kind === 'alley' || A.kind === 'crypt') return A.kind;
    if (A.id === 'great_hall' || A.id === 'throne_room') return 'greathall';
    if (A.id === 'chapel' || A.id === 'gatehouse') return A.id;
    if (A.kind === 'safe') return 'safe';
    if (A.floor <= 0.01) return 'courtyard';
    return /bridge/.test(A.id) ? 'bridge' : 'rampart';
  }

  function analyse(layout) {
    var an = { areas: [], byId: {}, towers: (layout.towers || []).slice(), links: [], linkById: {}, minx: 1e9, miny: 1e9, maxx: -1e9, maxy: -1e9 };
    (layout.areas || []).forEach(function (a, idx) {
      var poly = a.polygon && a.polygon.length >= 3 ? ccw(a.polygon) : (a.path ? outline(a.path, +a.width || 3) : null);
      if (!poly || poly.length < 3) return;
      var A = {
        a: a, idx: an.areas.length, id: a.id, kind: a.kind, poly: poly, floor: +a.floor || 0, height: +a.height || 0,
        roof: !!a.roof, under: a.under || 'solid', t: a.roof || a.height > 1.5 ? 1 : a.height > 0 ? 0.5 : 0, inner: [], edges: [], corners: [], size: Math.abs(signedArea(poly)), cx: 0, cy: 0
      };
      var n = poly.length, i;
      for (i = 0; i < n; i++) {
        var p = poly[i], q = poly[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6;
        var dx = (q[0] - p[0]) / len, dy = (q[1] - p[1]) / len;
        A.edges.push({ i: i, A: A, ax: p[0], ay: p[1], bx: q[0], by: q[1], len: len, dx: dx, dy: dy, nx: -dy, ny: dx, t: A.t, open: [], wins: [], shut: [], usedIn: [], usedOut: [] });
        A.cx += p[0] / n; A.cy += p[1] / n;
        if (a.kind !== 'outside') {
          an.minx = Math.min(an.minx, p[0]); an.maxx = Math.max(an.maxx, p[0]);
          an.miny = Math.min(an.miny, p[1]); an.maxy = Math.max(an.maxy, p[1]);
        }
      }
      for (i = 0; i < n; i++) {
        var e0 = A.edges[(i - 1 + n) % n], e1 = A.edges[i];
        var cr = e0.dx * e1.dy - e0.dy * e1.dx;
        A.corners.push({ x: e1.ax, y: e1.ay, ePrev: e0, eNext: e1, convex: cr > 1e-4, used: false });
      }
      // a point well inside (for camera tests and centre props)
      if (!inPoly(poly, A.cx, A.cy) && a.path) { var mid = a.path[Math.floor(a.path.length / 2)]; A.cx = mid[0]; A.cy = mid[1]; }
      an.areas.push(A);
      an.byId[a.id] = A;
    });
    (layout.links || []).forEach(function (k) {
      var pts = (k.points || []).map(function (p) { return [+p[0], +p[1], +(p[2] || 0)]; });
      if (pts.length < 2) return;
      var L = {
        k: k, id: k.id, pts: pts, hw: (+k.width || 2) / 2, type: k.type,
        covered: k.covered === undefined ? k.type === 'door' : !!k.covered, height: +k.height || 3.5
      };
      L.outline = outline(pts.map(function (p) { return [p[0], p[1]]; }), L.hw * 2);
      pts.forEach(function (p) {
        an.minx = Math.min(an.minx, p[0]); an.maxx = Math.max(an.maxx, p[0]);
        an.miny = Math.min(an.miny, p[1]); an.maxy = Math.max(an.maxy, p[1]);
      });
      [[k.from, pts[0]], [k.to, pts[pts.length - 1]]].forEach(function (pair) {
        var A = an.byId[pair[0]];
        if (!A) return;
        var best = null, bd = 0.3;
        A.edges.forEach(function (e) {
          var r = segDist(e.ax, e.ay, e.bx, e.by, pair[1][0], pair[1][1]);
          if (r.d < bd) { bd = r.d; best = { e: e, s: r.t * e.len }; }
        });
        if (best) best.e.open.push({ s: best.s, half: L.hw, keep: L.hw + 1, link: L, other: an.byId[pair[0] === k.from ? k.to : k.from] || null });
      });
      an.links.push(L);
      an.linkById[k.id] = L;
    });
    var nA = an.areas.length;
    an.adj = new Uint8Array(nA * nA);
    an.links.forEach(function (L) {
      var a = an.byId[L.k.from], b = an.byId[L.k.to];
      if (a && b) { an.adj[a.idx * nA + b.idx] = 1; an.adj[b.idx * nA + a.idx] = 1; }
    });
    an.areas.forEach(function (A) { A.role = roleOf(A); });
    // a gallery inside a tall room: only its edges along the room's walls are walls
    an.areas.forEach(function (A) {
      A.parent = A.a.within ? an.byId[A.a.within] : null;
      if (!A.parent) return;
      A.parent.inner.push(A);
      A.edges.forEach(function (e) {
        e.free = !A.parent.edges.some(function (w) {
          return segDist(w.ax, w.ay, w.bx, w.by, e.ax, e.ay).d < 0.02 && segDist(w.ax, w.ay, w.bx, w.by, e.bx, e.by).d < 0.02;
        });
      });
    });
    // real openings in the walls, stairs along them and things that stand against them
    an.windows = layout.windows || []; an.solids = layout.solids || []; an.shafts = layout.shafts || [];
    an.holes = [];
    an.windows.forEach(function (w) {
      var A = an.byId[w.area], half = w.width / 2;
      if (!A) return;
      A.edges.forEach(function (e) {
        var q = segDist(e.ax, e.ay, e.bx, e.by, w.pos[0], w.pos[1]), at = q.t * e.len;
        if (q.d > 0.05) return;
        e.wins.push({ s: at, half: half, sill: w.sill, height: w.height, broken: !!w.broken });
        e.usedIn.push([at - half - 0.3, at + half + 0.3]); e.usedOut.push([at - half - 0.3, at + half + 0.3]);
        an.holes.push({ x: w.pos[0] - e.nx, y: w.pos[1] - e.ny, half: half, z0: A.floor + w.sill, z1: A.floor + w.sill + w.height });
      });
    });
    an.links.forEach(function (L) {
      [[L.k.from, L.pts[0]], [L.k.to, L.pts[L.pts.length - 1]]].forEach(function (q) {
        an.holes.push({ x: q[1][0], y: q[1][1], half: L.hw, z0: q[1][2] - 0.3, z1: q[1][2] + L.height });
      });
    });
    an.areas.forEach(function (A) {
      A.edges.forEach(function (e) {
        function shut(x0, y0, x1, y1, z0, z1) { standsAt(A, e, x0, y0, x1, y1, z0, z1); }
        an.solids.forEach(function (q) { var b = q.rect; if (inPoly(A.poly, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2)) shut(b[0], b[1], b[2], b[3], q.floor, q.floor + q.height); });
        (layout.pickups || []).forEach(function (p) { if (p.rect && p.area === A.id) shut(p.rect[0], p.rect[1], p.rect[2], p.rect[3], p.pos[2], p.pos[2] + 3.2); });   // no painted window behind a station
        an.links.forEach(function (L) {
          if (L.covered || L.type !== 'stairs') return;
          for (var i = 0; i + 1 < L.pts.length; i++) {
            var p = L.pts[i], q = L.pts[i + 1], wx = p[0] === q[0] ? L.hw : 0, wy = wx ? 0 : L.hw;
            shut(Math.min(p[0], q[0]) - wx, Math.min(p[1], q[1]) - wy, Math.max(p[0], q[0]) + wx, Math.max(p[1], q[1]) + wy, Math.min(p[2], q[2]) - 0.5, Math.max(p[2], q[2]) + 1.2);
          }
        });
      });
    });
    an.solidHome = {}; an.standing = an.solids.slice();
    an.solids.forEach(function (q) {
      var x = (q.rect[0] + q.rect[2]) / 2, y = (q.rect[1] + q.rect[3]) / 2, best = null;
      an.areas.forEach(function (A) { if (A.floor <= q.floor + 0.01 && inPoly(A.poly, x, y) && (!best || A.floor > best.floor)) best = A; });
      an.solidHome[q.id] = best;
    });
    an.chapel = an.byId.chapel || null;
    an.greatHall = an.byId.great_hall || null;
    an.tower = an.byId.tower_top || null;
    return an;
  }

  // something stands against this wall: [from, to, how high above the floor]
  function standsAt(A, e, x0, y0, x1, y1, z0, z1) {
    if (z0 > A.floor + 3.2 || z1 < A.floor + 0.2) return;
    var lo = 1e9, hi = -1e9, near = 1e9;
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(function (p) {
      var along = (p[0] - e.ax) * e.dx + (p[1] - e.ay) * e.dy, off = (p[0] - e.ax) * e.nx + (p[1] - e.ay) * e.ny;
      lo = Math.min(lo, along); hi = Math.max(hi, along); near = Math.min(near, off < -0.3 ? 1e9 : off);
    });
    if (near < 0.7 && hi > 0 && lo < e.len) e.shut.push([lo - 0.15, hi + 0.15, z1 - A.floor]);
  }
  // Furniture and stations stand in the rooms once the architecture is up, which goes behind them.
  function moveIn(layout) {
    (layout.furniture || []).forEach(function (f) {
      var A = AN.byId[f.area], b = f.rect;
      AN.standing.push({ rect: b, floor: f.pos[2], height: f.height });
      if (A) A.edges.forEach(function (e) { standsAt(A, e, b[0], b[1], b[2], b[3], f.pos[2], f.pos[2] + f.height); });
    });
    (layout.pickups || []).forEach(function (p) {
      if (!p.rect) return;
      AN.standing.push({ rect: p.rect, floor: p.pos[2], height: 3.2 });
    });
    (layout.spawns || []).forEach(function (q) {
      var x = q.pos[0], y = q.pos[1], z = q.pos[2] || 0;
      AN.standing.push({ rect: [x - 0.7, y - 0.7, x + 0.7, y + 0.7], floor: z, height: 1.2 });
    });
  }

  // Is anything of the castle (a room with its walls and roof, a place where people walk, a link) in
  // this box? `flat`: for things that only stand out a hand's width from a wall; those may hang over
  // open ground.
  function blocked(x, y, z0, z1, margin, skip, flat) {
    var i, A, L;
    for (i = 0; i < AN.areas.length; i++) {
      A = AN.areas[i];
      if (A === skip || (skip && (A.parent === skip || skip.parent === A))) continue;
      var bx = A.box || (A.box = boxOf(A.poly)), far = margin + 1;
      if (x < bx[0] - far || x > bx[2] + far || y < bx[1] - far || y > bx[3] + far) continue;
      var base = A.under === 'open' ? A.floor - 0.5 : A.floor;
      if (A.roof) {
        if (!nearPoly(A.poly, x, y, margin + A.t)) continue;
        var top = A.floor + A.height + 0.5;
        if (A.a.roof_rise) {
          var wide = bx[2] - bx[0] > bx[3] - bx[1], half = (wide ? bx[3] - bx[1] : bx[2] - bx[0]) / 2;      // the roof stands on the inner side of the walls
          var off = wide ? Math.abs(y - (bx[1] + bx[3]) / 2) : Math.abs(x - (bx[0] + bx[2]) / 2);
          top += A.a.roof_rise * Math.max(0, 1 - off / half);
        }
        if (z1 > base && z0 < top) return true;
        continue;
      }
      var inAir = inPoly(A.poly, x, y);
      if (!(flat && inAir) && nearPoly(A.poly, x, y, margin) && z1 > base && z0 < A.floor + Math.max(A.kind === 'outside' ? 0 : A.height, 2.6)) return true;
      if (A.t && !inAir && nearPoly(A.poly, x, y, margin + A.t) && z1 > base && z0 < A.floor + A.height) return true;
    }
    for (i = 0; i < AN.links.length; i++) {
      L = AN.links[i];
      var r = linkDist(L, x, y);
      if (r.d > L.hw + margin) continue;
      var zb = r.z - 0.6, zt = r.z + (L.covered ? L.height + 0.5 : 2.6);
      if (z1 > zb && z0 < zt) return true;
    }
    for (i = 0; i < AN.towers.length; i++) {
      var t = AN.towers[i];
      if (t !== skip && z0 < t.top && Math.hypot(x - t.center[0], y - t.center[1]) < t.radius + margin) return true;
    }
    return false;
  }
  function boxOf(p) {
    var b = [1e9, 1e9, -1e9, -1e9];
    p.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); });
    return b;
  }
  // the outside of a wall is open air at height z
  function openAir(e, s, z, dist) {
    var px = e.ax + e.dx * s - e.nx * (dist + e.t), py = e.ay + e.dy * s - e.ny * (dist + e.t);
    return !blocked(px, py, z - 0.5, z + 0.5, 0, e.A, true);
  }
  // Two faces of one wall belong to two areas; what one of them hangs on it is written down here.
  function takenAt(x, y, z0, z1, half) {
    return AN.holes.some(function (h) { return z1 > h.z0 && z0 < h.z1 && Math.abs(x - h.x) + Math.abs(y - h.y) < half + h.half + 0.35 && Math.min(Math.abs(x - h.x), Math.abs(y - h.y)) < 1.3; });
  }
  function take(x, y, z0, z1, half) { AN.holes.push({ x: x, y: y, z0: z0, z1: z1, half: half }); }
  // is this bit of floor there at all, with nothing standing on it?
  function floorFree(A, x, y, r) {
    if (!inPoly(A.poly, x, y)) return false;
    return !AN.standing.some(function (q) { return q.floor < A.floor + 1 && q.floor + q.height > A.floor && x > q.rect[0] - r && x < q.rect[2] + r && y > q.rect[1] - r && y < q.rect[3] + r; }) &&
      !AN.shafts.some(function (q) { return Math.abs(q.to - A.floor) < 0.1 && x > q.rect[0] - r && x < q.rect[2] + r && y > q.rect[1] - r && y < q.rect[3] + r; }) &&
      !AN.links.some(function (L) { if (L.covered) return false; var d = linkDist(L, x, y), lo = Math.min(L.pts[0][2], L.pts[L.pts.length - 1][2]), hi = Math.max(L.pts[0][2], L.pts[L.pts.length - 1][2]); return d.d < L.hw + r && lo < A.floor + 0.5 && hi > A.floor - 0.5; });
  }

  // ---------------------------------------------------------------------------------------------
  // material(kind, surface, item)
  // ---------------------------------------------------------------------------------------------
  var MATS = {};
  function material(kind, surface, item) {
    if (!T) return null;
    var id = item && item.id !== undefined ? item.id : '', home = kind === 'solid' && AN ? AN.solidHome[id] : null, L = kind === 'link' && AN ? AN.linkById[id] : null;
    if (home) id = (home.kind === 'crypt' || !home.roof ? home.kind : home.id) + (item.kind === 'niche' ? ' niche' : '');
    if (L && L.type !== 'stairs') id = 'door' + L.pts[0][2] + (warmLink(L) ? 'w' : 'c');
    var key = kind + '|' + surface + '|' + id;
    if (MATS[key]) return MATS[key];
    var m = null;
    try { m = buildMaterial(kind, surface, item); } catch (err) { m = null; }
    if (!m) m = new T.MeshStandardMaterial({ color: 0x55504a, roughness: 0.9, side: T.DoubleSide });
    MATS[key] = m;
    return m;
  }

  function warmLink(L) {
    var a = AN.byId[L.k.from], b = AN.byId[L.k.to];
    return L.pts[0][2] < -1 ? false : !!((a && a.roof) || (b && b.roof));
  }

  // rooms with painted plaster instead of bare stone, and rooms with boards on the floor
  var PAINTED = {
    chapel: [0.62, 0.50, 0.44], great_hall: [0.62, 0.50, 0.44], hall_gallery: [0.62, 0.50, 0.44], throne_room: [0.56, 0.36, 0.33], red_room: [0.66, 0.20, 0.17],
    red_chamber: [0.62, 0.22, 0.18], solar: [0.50, 0.46, 0.36], library: [0.40, 0.44, 0.36], council_chamber: [0.46, 0.42, 0.46], long_gallery: [0.48, 0.44, 0.38], entrance_hall: [0.64, 0.56, 0.48], organ_loft: [0.62, 0.50, 0.44]
  };
  var BOARDS = { library: 1, solar: 1, dormitory: 1, barracks_loft: 1, tower_study: 1, alchemist: 1, clock_room: 1, bell_room: 1, long_gallery: 1, stables: 1, portcullis_room: 1, organ_loft: 1, hall_gallery: 1 };
  var EARTH = { graveyard: 'ground', priory_garden: 'ground', stable_yard: 'alley', gallows_yard: 'alley', ruined_hall: 'flag' };
  var DRAIN = { courtyard: [0, -29, 0.3927, 2.9], inner_court: [0, 31, 0.3927, 3.4] };   // the gutters run to the fountain, and to the broken floor

  function buildMaterial(kind, surface, item) {
    var A = item && item.id !== undefined && AN ? AN.byId[item.id] : null;
    var L = item && item.id !== undefined && AN && kind === 'link' ? AN.linkById[item.id] : null;
    if (kind === 'link') A = null;
    if (surface === 'cliff') return makeSurface({ tex: 'rock', color: [0.86, 0.87, 0.92], feature: 'terrain', P: [0, 0, 0, 0], bump: 1.5 });
    if (surface === 'terrain' || kind === 'terrain') {
      return makeSurface({ tex: 'ground', color: [0.95, 0.95, 0.95], feature: 'terrain', P: [0, 0, 0, 0], bump: 1 });
    }
    var K = kindOf(kind);
    var seed = hashStr((item && item.id) || kind + surface);
    var ox = hh(seed, 1) * 4, oy = hh(seed, 2) * 4;
    if (L) return linkMaterial(L, surface, ox, oy);
    if (kind === 'solid') {
      var H = AN && AN.solidHome[item.id], HK = H ? kindOf(H.kind) : KIND.open, fine = H && H.role === 'greathall' && item.kind !== 'niche';
      return makeSurface({ tex: fine ? 'smooth' : H && H.roof ? 'wall' : 'outer', color: fine ? [0.62, 0.50, 0.44] : H && H.roof ? HK.wallTint : [1, 1, 1], feature: 'wall', interior: H && H.roof ? 1 : 0, moonIn: HK.moonIn, ambIn: HK.ambIn,
        floor: H ? H.floor : 0, top: 1e3, ox: 0.31, oy: 0.17, P: [HK.moss, HK.wet, 0, 0.8] });
    }
    var role = A ? A.role : (kind === 'open' ? 'rampart' : kind);
    var floor = A ? A.floor : (item ? +item.floor || 0 : 0);
    var height = A ? A.height : (item ? +item.height || 0 : 0);
    var roof = A ? A.roof : !!(item && item.roof);
    var poly = A ? A.poly : null;
    var interior = (roof || kind === 'alley') ? 1 : 0;
    var aoWall = clamp01(height / 3);
    var base = { poly: poly, floor: floor, top: floor + height, interior: interior, moonIn: K.moonIn, ambIn: K.ambIn, ox: ox, oy: oy };
    var o;
    if (surface === 'wall') {
      o = Object.assign({}, base, {
        tex: roof ? (floor < 0 ? 'rubble' : 'wall') : 'outer', color: roof ? K.wallTint : [1, 1, 1],
        feature: 'wall', P: [K.moss, K.wet, roof ? K.soot : 0, 1],
        moss: kind === 'alley' ? [0.42, 0.6, 0.32] : [0.55, 0.7, 0.45]
      });
      if (PAINTED[A ? A.id : '']) { o.tex = 'smooth'; o.color = PAINTED[A.id]; }
      return makeSurface(o);
    }
    if (surface === 'floor') {
      o = Object.assign({}, base, { feature: 'floor', P: [0, K.wet, 0, aoWall * 0.95], color: [1, 1, 1] });
      if (role === 'courtyard') {
        o.tex = EARTH[A ? A.id : ''] || 'cobble'; o.color = o.tex === 'cobble' ? [0.62, 0.64, 0.7] : o.tex === 'ground' ? [0.95, 0.95, 0.95] : [0.82, 0.85, 0.86];
        o.P = [0, o.tex === 'ground' ? 0.2 : 0.5, 0, aoWall];
        if (A && DRAIN[A.id]) o.channels = DRAIN[A.id];
      } else if (role === 'bridge') {
        o.tex = 'timber'; o.color = [0.8, 0.78, 0.76]; o.P = [0, 0.4, 0, 0.5];
        o.angle = A ? bridgeAngle(A) : 0;
      } else if (kind === 'hall') {
        o.tex = floor < 0 ? 'alley' : 'hall'; o.color = [1, 0.95, 0.9]; o.P = [0, floor < 0 ? 0.8 : K.wet, 0, aoWall];
      } else if (kind === 'crypt') {
        o.tex = 'flag'; o.color = [0.70, 0.76, 0.68]; o.P = [0, A && A.id === 'flooded_crypt' ? 2.2 : 0.8, 0, aoWall];
      } else if (kind === 'alley') {
        o.tex = 'alley'; o.color = [0.85, 0.92, 0.85]; o.P = [0, 1, 0, aoWall];
      } else if (kind === 'outside') {
        o.tex = 'ground'; o.color = [0.95, 0.95, 0.95]; o.P = [0, 0, 0, 0];
      } else if (kind === 'safe') {
        o.tex = A && BOARDS[A.id] ? 'timber' : 'flag'; o.color = o.tex === 'timber' ? [0.92, 0.82, 0.72] : [1.0, 0.92, 0.84];
        if (A && role === 'greathall') { var rn = runnerOf(A); if (rn) { o.runner = rn[0]; o.runner2 = rn[1]; } }
      } else {
        o.tex = 'flag'; o.color = [0.82, 0.86, 0.95];
      }
      return makeSurface(o);
    }
    if (surface === 'ceiling') {
      var deep = floor < 0;
      return makeSurface(Object.assign({}, base, { tex: deep ? 'rock' : 'timber', color: deep ? [0.7, 0.72, 0.66] : [0.62, 0.56, 0.5], feature: 'floor', interior: 1, P: [0, 0, 0, 0.9] }));
    }
    if (surface === 'roof') {
      return makeSurface(Object.assign({}, base, { tex: 'slate', color: [0.9, 0.92, 1.0], feature: null, interior: 0, poly: null, P: [0, 0, 0, 0] }));
    }
    if (surface === 'under') {
      return makeSurface(Object.assign({}, base, {
        tex: 'outer', color: [1, 1, 1], feature: 'under', interior: 0, poly: null, floor: 0, P: [0.6, 0, 0, 0],
        rockH: floor > 0.5 ? -99 : roof ? 1.5 : 0.8
      }));
    }
    if (surface === 'rail' || surface === 'stairs') return linkMaterial({ pts: [[0, 0, 0], [1, 0, 0]], hw: 1, covered: false, k: {} }, surface, ox, oy);
    return makeSurface(Object.assign({}, base, { tex: roof ? 'wall' : 'outer', color: roof ? K.wallTint : [1, 1, 1], feature: 'wall', P: [K.moss, K.wet, 0, 0.5] }));
  }

  function linkMaterial(L, surface, ox, oy) {
    var inside = L.covered ? 1 : 0, K = KIND.link;
    var fromA = AN && AN.byId[L.k.from], toA = AN && AN.byId[L.k.to];
    var z0 = L.pts[0][2], deep = Math.min(z0, L.pts[L.pts.length - 1][2]) < -1, door = L.type && L.type !== 'stairs';
    // stairs inside a room are lit by the room
    if (!L.covered && fromA && (fromA.roof || (toA && toA.roof))) inside = 1;
    var base = { interior: inside, moonIn: 0, ambIn: deep ? KIND.crypt.ambIn : fromA && (fromA.roof || (toA && toA.roof)) ? KIND.safe.ambIn : K.ambIn, ox: ox, oy: oy, floor: z0, top: z0 + L.height };
    var around = door ? null : L.outline;
    if (surface === 'stairs') {
      return makeSurface(Object.assign({}, base, { tex: 'flag', color: [0.95, 0.92, 0.88], feature: 'stairs', path: L.pts, halfW: L.hw, P: [0, 0, 0, 0] }));
    }
    if (surface === 'floor') {
      var wood = (fromA && fromA.role === 'bridge') || (toA && toA.role === 'bridge');
      return makeSurface(Object.assign({}, base, { tex: wood ? 'timber' : 'flag', color: wood ? [0.8, 0.78, 0.76] : [0.95, 0.92, 0.88], feature: 'floor', poly: around, P: [0, inside ? 0 : 0.5, 0, 0] }));
    }
    if (surface === 'ceiling') {
      return makeSurface(Object.assign({}, base, { tex: 'timber', color: [0.6, 0.55, 0.5], feature: 'floor', interior: 1, poly: around, P: [0, 0, 0, 0.6] }));
    }
    if (surface === 'under' && !deep && (L.covered || !inside)) {   // the outside of a stair tower, the underside of outdoor stairs
      return makeSurface(Object.assign({}, base, { tex: 'outer', color: [1, 1, 1], feature: 'under', interior: 0, poly: null, floor: 0, P: [0.6, 0, 0, 0], rockH: z0 > 0.5 ? -99 : 1.5 }));
    }
    if (surface === 'rail' || (surface === 'under' && !deep)) {
      return makeSurface(Object.assign({}, base, { tex: inside ? 'wall' : 'outer', color: inside ? [0.95, 0.88, 0.8] : [1, 1, 1], feature: 'wall', P: [0.4, 0, 0, 0] }));
    }
    return makeSurface(Object.assign({}, base, { tex: 'wall', color: [0.95, 0.9, 0.85], feature: 'wall', poly: around, P: [0.4, 0.2, door ? 0 : 0.6, 1] }));
  }

  function bridgeAngle(A) {
    var best = null;
    A.edges.forEach(function (e) { if (!best || e.len > best.len) best = e; });
    // planks run along u; lay them across the bridge
    return best ? Math.atan2(best.dy, best.dx) + Math.PI / 2 : 0;
  }
  function runnerOf(A) {
    var best = null;
    A.edges.forEach(function (e) { if (!best || e.len > best.len) best = e; });
    if (!best) return null;
    // extent of the room along and across the long axis, through the middle point
    var dx = best.dx, dy = best.dy, minA = 1e9, maxA = -1e9, minC = 1e9, maxC = -1e9;
    A.poly.forEach(function (p) {
      var a = (p[0] - A.cx) * dx + (p[1] - A.cy) * dy, c = -(p[0] - A.cx) * dy + (p[1] - A.cy) * dx;
      minA = Math.min(minA, a); maxA = Math.max(maxA, a); minC = Math.min(minC, c); maxC = Math.max(maxC, c);
    });
    var len = maxA - minA, wid = maxC - minC;
    if (len < 6 || wid < 5) return null;
    var cx = A.cx + dx * (minA + maxA) / 2 - dy * (minC + maxC) / 2, cy = A.cy + dy * (minA + maxA) / 2 + dx * (minC + maxC) / 2;
    return [[cx, cy, dx, dy], [len / 2 - 1.4, Math.min(1.6, wid * 0.16), 0, 0]];
  }

  // ---------------------------------------------------------------------------------------------
  // Sky: gradient, stars, a large moon with halo, moving storm clouds, lightning, far mountains
  // ---------------------------------------------------------------------------------------------
  var SKY_VERT = [
    'varying vec3 vDir;',
    'void main() {',
    '	vDir = position;',
    // as far away as can be: drawn after the castle, only where the castle leaves it open
    '	gl_Position = ( projectionMatrix * modelViewMatrix * vec4( position, 1.0 ) ).xyww;',
    '}'
  ].join('\n');
  var SKY_FRAG = [
    'uniform float uTime;',
    'uniform vec3 uMoonDir;',
    'uniform vec3 uSunDir;',
    'uniform float uFlash;',
    'uniform float uBolt;',
    'uniform vec3 uFlashDir;',
    'uniform vec3 uHorizon;',
    'uniform vec3 uZenith;',
    'varying vec3 vDir;',
    'float h11( float p ) { return fract( sin( p * 127.1 ) * 43758.5453 ); }',
    'float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }',
    'float h31( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }',
    'float n2( vec2 p ) { vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );',
    '	return mix( mix( h21( i ), h21( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h21( i + vec2( 0.0, 1.0 ) ), h21( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }',
    'float n1( float x ) { float i = floor( x ); float f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( h11( i ), h11( i + 1.0 ), f ); }',
    'float fbm( vec2 p ) { float s = 0.0; float a = 0.5; for ( int i = 0; i < 6; i ++ ) { s += a * n2( p ); p = mat2( 1.6, 1.2, - 1.2, 1.6 ) * p + 7.3; a *= 0.5; } return s; }',
    'float fbm3( vec2 p ) { float s = 0.0; float a = 0.5; for ( int i = 0; i < 4; i ++ ) { s += a * n2( p ); p = mat2( 1.6, 1.2, - 1.2, 1.6 ) * p + 3.1; a *= 0.5; } return s; }',
    'void main() {',
    '	vec3 d = normalize( vDir );',
    '	float h = d.y;',
    '	float az = atan( d.z, d.x );',
    '	vec3 col = mix( uHorizon, uZenith, pow( clamp( h, 0.0, 1.0 ), 0.42 ) );',
    // the last light: a band of fire along the horizon, strongest where the sun goes down
    '	float sunAz = atan( uSunDir.z, uSunDir.x );',
    '	float daz0 = mod( az - sunAz + 3.14159, 6.28318 ) - 3.14159;',
    '	float toSun = exp( - daz0 * daz0 * 0.55 );',
    '	float up = max( h, 0.0 );',
    '	col = mix( col, vec3( 0.80, 0.33, 0.16 ), exp( - up * 5.5 ) * ( 0.12 + 0.80 * toSun ) );',
    '	col = mix( col, vec3( 1.0, 0.62, 0.26 ), exp( - up * 13.0 ) * toSun * 0.75 );',
    '	col += vec3( 0.20, 0.05, 0.10 ) * exp( - abs( up - 0.26 ) * 6.0 ) * ( 0.25 + 0.5 * toSun );',
    // stars
    '	vec3 sp = d * 170.0; vec3 c = floor( sp ); vec3 f = fract( sp ) - 0.5;',
    '	float r = h31( c );',
    '	float st = 0.0;',
    '	if ( r > 0.982 ) {',
    '		vec3 o = vec3( h31( c + 1.7 ), h31( c + 3.1 ), h31( c + 5.3 ) ) - 0.5;',
    '		float dd = length( f - o * 0.6 );',
    '		float tw = 0.6 + 0.4 * sin( uTime * ( 1.3 + r * 4.0 ) + r * 91.0 );',
    '		st = smoothstep( 0.2, 0.0, dd ) * ( 0.25 + ( r - 0.982 ) / 0.018 ) * tw;',
    '	}',
    '	col += vec3( 0.8, 0.85, 1.0 ) * st * smoothstep( 0.3, 0.8, h ) * 0.4;',
    // moon
    '	float md = dot( d, uMoonDir );',
    '	float ang = acos( clamp( md, - 1.0, 1.0 ) );',
    '	float R = 0.05;',
    '	vec3 mu = normalize( cross( uMoonDir, vec3( 0.0, 1.0, 0.0 ) ) );',
    '	vec3 mv = cross( mu, uMoonDir );',
    '	vec2 mp = vec2( dot( d, mu ), dot( d, mv ) ) / R;',
    '	float mr = length( mp );',
    '	float disc = ( 1.0 - smoothstep( 0.965, 1.0, mr ) ) * step( 0.0, md );',
    '	float maria = fbm3( mp * 1.7 + 4.0 );',
    '	float crat = smoothstep( 0.55, 0.62, fbm3( mp * 5.0 + 1.0 ) ) * 0.25;',
    '	float limb = sqrt( max( 0.0, 1.0 - mr * mr ) );',
    '	vec3 moonC = vec3( 0.93, 0.91, 0.86 ) * ( 0.58 + 0.42 * smoothstep( 0.32, 0.62, maria ) - crat ) * ( 0.5 + 0.5 * limb ) * 1.15;',
    '	float halo = exp( - ang * ang * 70.0 ) * 0.3 + exp( - ang * 4.5 ) * 0.09;',
    // clouds
    '	vec2 cp = d.xz / ( max( h, 0.0 ) + 0.09 );',
    '	vec2 wnd = vec2( 0.016, 0.006 ) * uTime;',
    '	float c1 = fbm( cp * 0.42 + wnd );',
    '	float c2 = fbm( cp * 0.42 + wnd + normalize( uMoonDir.xz + 1e-4 ) * 0.07 );',
    '	float cover = smoothstep( 0.27, 0.47, c1 ) * smoothstep( 0.0, 0.14, h );',
    '	float lit = clamp( ( c1 - c2 ) * 11.0 + 0.3, 0.0, 1.0 );',
    '	float nearMoon = exp( - ang * 2.0 );',
    '	float c3 = fbm( cp * 0.42 + wnd + normalize( uSunDir.xz + 1e-4 ) * 0.09 );',
    '	float fire = clamp( ( c1 - c3 ) * 10.0 + 0.35, 0.0, 1.0 );',
    '	float sa = acos( clamp( dot( d, uSunDir ), - 1.0, 1.0 ) );',
    '	float low = exp( - up * 2.6 );',
    '	vec3 cloudC = mix( vec3( 0.10, 0.085, 0.14 ), vec3( 0.30, 0.17, 0.20 ), low * 0.8 );',
    '	cloudC += vec3( 0.85, 0.30, 0.12 ) * fire * ( 0.16 + 0.95 * exp( - sa * 0.95 ) ) * ( 0.45 + 0.55 * low );',
    '	cloudC += vec3( 0.14, 0.13, 0.18 ) * nearMoon * lit;',
    '	float fl = uFlash * ( 0.2 + 0.8 * exp( - distance( d, uFlashDir ) * 2.2 ) );',
    '	cloudC += vec3( 0.55, 0.6, 0.8 ) * fl * ( 0.4 + c1 );',
    '	col += vec3( 0.55, 0.5, 0.6 ) * halo * 0.3 * ( 1.0 - cover * 0.75 );',
    '	col = mix( col, mix( col, moonC, 0.72 ), disc * ( 1.0 - smoothstep( 0.25, 0.85, cover ) ) );',
    '	float sunD = 1.0 - smoothstep( 0.040, 0.0425, sa );',
    '	vec3 sunC = mix( vec3( 1.0, 0.36, 0.12 ), vec3( 1.0, 0.80, 0.45 ), smoothstep( 0.1, 0.24, h ) );',
    '	col += vec3( 1.0, 0.42, 0.14 ) * ( exp( - sa * 7.0 ) * 0.55 + exp( - sa * 2.2 ) * 0.16 );',
    '	col = mix( col, cloudC, cover * 0.9 );',
    '	col = mix( col, sunC, sunD * ( 1.0 - 0.75 * cover ) );',
    '	col += vec3( 1.0, 0.45, 0.16 ) * exp( - sa * 11.0 ) * 0.35;',
    '	col += vec3( 0.2, 0.22, 0.32 ) * uFlash * 0.3 * smoothstep( - 0.1, 0.5, h );',
    // lightning bolt
    '	float baz = atan( uFlashDir.z, uFlashDir.x );',
    '	float daz = mod( az - baz + 3.14159, 6.28318 ) - 3.14159;',
    '	float seed = floor( uFlashDir.x * 50.0 + uFlashDir.z * 70.0 );',
    '	float off = ( n1( h * 28.0 + seed ) - 0.5 ) * 0.05 + ( n1( h * 95.0 + seed * 3.0 ) - 0.5 ) * 0.012;',
    '	float off2 = off + ( n1( h * 40.0 + seed * 7.0 ) - 0.5 ) * 0.06 * smoothstep( 0.16, 0.05, h );',
    '	float bolt = exp( - abs( daz - off ) * 900.0 ) + 0.6 * exp( - abs( daz - off2 ) * 1300.0 ) * step( h, 0.14 );',
    '	bolt *= smoothstep( 0.0, 0.03, h ) * ( 1.0 - smoothstep( 0.2, 0.24, h ) );',
    '	col += vec3( 0.85, 0.9, 1.0 ) * ( bolt * 2.2 + exp( - abs( daz - off ) * 60.0 ) * 0.25 * step( h, 0.24 ) * step( 0.0, h ) ) * uBolt;',
    // mountains
    '	vec2 ap = vec2( cos( az ), sin( az ) );',
    '	float mh = 0.012 + 0.075 * fbm3( ap * 1.8 + 1.3 ) * smoothstep( 0.25, 0.75, fbm3( ap * 0.8 + 4.0 ) ) + 0.012 * n2( ap * 14.0 );',
    '	float m = 1.0 - smoothstep( mh - 0.0015, mh + 0.0015, h );',
    '	vec3 mc = mix( uHorizon, mix( vec3( 0.16, 0.11, 0.15 ), vec3( 0.36, 0.15, 0.11 ), toSun ), smoothstep( 0.0, mh, h ) );',
    '	mc += vec3( 0.25, 0.28, 0.35 ) * uFlash * 0.15;',
    '	col = mix( col, mc, m );',
    '	col = mix( col, uHorizon, smoothstep( 0.0, - 0.04, h ) );',
    '	gl_FragColor = vec4( col, 1.0 );',
    '}'
  ].join('\n');

  // violet light from the sky, blood orange from the sun
  var HEMI_SKY = [0.41, 0.43, 0.72], HEMI_GROUND = [0.26, 0.17, 0.15], HEMI_I = 1.25, MOON_COL = [1.0, 0.47, 0.2], MOON_I = 2.3;
  var SKY = null, HEMI = null, MOON = null, POOL = [];
  var MOON_DIR = null;

  function layoutDir(az, el) {
    var a = az * Math.PI / 180, b = el * Math.PI / 180;
    return new T.Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), -Math.cos(b) * Math.sin(a)).normalize();
  }
  function buildSky() {
    var g = new T.SphereGeometry(440, 48, 24);
    var m = new T.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: T.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTime: U.time, uFlash: U.flash, uBolt: U.bolt, uFlashDir: U.flashDir,
        uSunDir: { value: MOON_DIR.clone() },
        uMoonDir: { value: layoutDir(DISC_AZ, DISC_EL) },
        uHorizon: { value: new T.Vector3().fromArray(MIST_COL) },
        uZenith: { value: new T.Vector3(0.075, 0.075, 0.17) }
      }
    });
    SKY = new T.Mesh(g, m);
    SKY.renderOrder = 1;
    SKY.frustumCulled = false;
    SKY.name = 'castle-look-sky';
    CTX.scene.add(SKY);
  }

  // ---------------------------------------------------------------------------------------------
  // init
  // ---------------------------------------------------------------------------------------------
  function init(ctx) {
    CTX = ctx;
    T = ctx.THREE || window.THREE;
    var r = ctx.renderer;
    try { ANISO = Math.min(8, r.capabilities.getMaxAnisotropy()); } catch (e) { ANISO = 4; }
    installFog();
    U.flashDir.value = new T.Vector3(1, 0.1, 0);
    U.wind.value = new T.Vector2(0.8, 0.35);
    U.cam.value = new T.Vector3();
    U.propAmbIn.value = new T.Vector3(1.0, 0.7, 0.53);
    var me = SUN_EL * Math.PI / 180, ma = SUN_AZ * Math.PI / 180;
    MOON_DIR = new T.Vector3(Math.cos(me) * Math.cos(ma), Math.sin(me), -Math.cos(me) * Math.sin(ma)).normalize();
    AN = analyse(ctx.layout || { areas: [], links: [] });
    PLATEAU = (ctx.layout && ctx.layout.plateau) || null;

    SAVED = {
      toneMapping: r.toneMapping, exposure: r.toneMappingExposure, encoding: r.outputEncoding, background: ctx.scene.background
    };
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputEncoding = T.sRGBEncoding;
    SAVED.moodToneMapping = r.toneMapping; SAVED.moodExposure = r.toneMappingExposure; SAVED.moodEncoding = r.outputEncoding;

    ctx.scene.background = new T.Color(MIST_COL[0], MIST_COL[1], MIST_COL[2]);
    ctx.scene.fog = new T.FogExp2(new T.Color(FOG_COL[0], FOG_COL[1], FOG_COL[2]), FOG_DENSITY);
    SAVED.fog = ctx.scene.fog;
    SAVED.moodBackground = ctx.scene.background;

    HEMI = new T.HemisphereLight(new T.Color(HEMI_SKY[0], HEMI_SKY[1], HEMI_SKY[2]), new T.Color(HEMI_GROUND[0], HEMI_GROUND[1], HEMI_GROUND[2]), HEMI_I);
    HEMI.name = 'castle-look-sky-light';
    ctx.scene.add(HEMI);
    MOON = new T.DirectionalLight(new T.Color(MOON_COL[0], MOON_COL[1], MOON_COL[2]), MOON_I);
    MOON.position.copy(MOON_DIR).multiplyScalar(200);
    MOON.name = 'castle-look-moon';
    ctx.scene.add(MOON);
    ctx.scene.add(MOON.target);
    for (var i = 0; i < 8; i++) {
      var p = new T.PointLight(0xff9040, 0, 12, 2);
      p.name = 'castle-look-fire-' + i;
      ctx.scene.add(p);
      POOL.push({ light: p, fire: -1, w: 0 });
    }
    buildSky();
  }

  // ---------------------------------------------------------------------------------------------
  // Prop geometry, built once from primitives, with vertex colours (linear)
  // ---------------------------------------------------------------------------------------------
  var C_IRON = [0.035, 0.032, 0.03], C_BONE = [0.30, 0.27, 0.21], C_WOOD = [0.07, 0.045, 0.028], C_SKIN = [0.13, 0.12, 0.105];
  var C_BLOOD = [0.085, 0.004, 0.004], C_DARK = [0.004, 0.003, 0.003], C_ROPE = [0.09, 0.07, 0.04];
  var C_CLOTH = [0.07, 0.004, 0.006], C_WAX = [0.42, 0.38, 0.30], C_CROW = [0.008, 0.008, 0.01];

  function GB() { this.p = []; this.n = []; this.c = []; this.u = []; }
  GB.prototype.add = function (geo, m, col) {
    if (geo.p) {                             // a shape from carve.js: hollows come with their own shade
      var e = m.elements, k = new T.Matrix3().getNormalMatrix(m).elements, a = geo.p, b = geo.n, q, x, y, z, l;
      for (q = 0; q < a.length; q += 3) {
        x = a[q]; y = a[q + 1]; z = a[q + 2];
        this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        x = k[0] * b[q] + k[3] * b[q + 1] + k[6] * b[q + 2]; y = k[1] * b[q] + k[4] * b[q + 1] + k[7] * b[q + 2]; z = k[2] * b[q] + k[5] * b[q + 1] + k[8] * b[q + 2];
        l = Math.sqrt(x * x + y * y + z * z) || 1; this.n.push(x / l, y / l, z / l);
        l = geo.s[q / 3]; this.c.push(col[0] * l, col[1] * l, col[2] * l); this.u.push(0, 0);
      }
      return this;
    }
    var g = geo.index ? geo.toNonIndexed() : geo;
    var P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv;
    var nm = new T.Matrix3().getNormalMatrix(m), v = new T.Vector3();
    for (var i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      this.c.push(col[0], col[1], col[2]);
      if (UV) this.u.push(UV.getX(i), UV.getY(i)); else this.u.push(0, 0);
    }
    return this;
  };
  GB.prototype.geo = function () {
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
    return g;
  };
  function V(x, y, z) { return new T.Vector3(x, y, z); }
  function M(x, y, z, rx, ry, rz, sx, sy, sz) {
    var q = new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0, 'YXZ'));
    var s = sx === undefined ? 1 : sx;
    return new T.Matrix4().compose(V(x, y, z), q, V(s, sy === undefined ? s : sy, sz === undefined ? s : sz));
  }
  function mul(a, b) { return new T.Matrix4().multiplyMatrices(a, b); }
  // a rod between two points
  function seg(gb, base, a, b, r0, r1, col, rad) {
    var d = new T.Vector3().subVectors(b, a), len = d.length();
    if (len < 1e-5) return;
    var g = new T.CylinderGeometry(r1, r0, len, rad || 6, 1, false);
    var q = new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
    var m = new T.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1));
    gb.add(g, mul(base, m), col);
  }
  function ball(gb, base, p, r, col, sx, sy, sz, w, h) {
    var g = new T.SphereGeometry(r, w || 8, h || 6);
    gb.add(g, mul(base, M(p.x, p.y, p.z, 0, 0, 0, sx || 1, sy || sx || 1, sz || sx || 1)), col);
  }
  function box(gb, base, x, y, z, w, h, d, col, rx, ry, rz) {
    var worn = window.CastleCarve && Math.min(w, h, d) >= 0.04;
    gb.add(worn ? window.CastleCarve.block(w, h, d) : new T.BoxGeometry(w, h, d), mul(base, M(x, y, z, rx, ry, rz)), col);
  }
  var GEO = {};
  function geoOf(name) {
    if (!GEO[name]) GEO[name] = MAKE[name]();
    return GEO[name];
  }
  var MAKE = {};
  // fixed places on the detailed models (tools/prep_model.js keeps them there)
  var TORCH_TIP = [0, 0.43, 0.36];    // the flame of a wall torch: wall at z = 0, room towards +z
  var ARM_HOOK = [0, -0.08, 1.3];     // where things hang on the iron arm
  var CHAND_DROP = 2.0;               // the ring of a chandelier, below the ceiling; candle cups at radius 0.9
  MAKE.bat = function () {
    var gb = new GB(), I = new T.Matrix4();
    ball(gb, I, V(0, 0, 0), 0.05, C_CROW, 0.8, 0.7, 1.8);
    ball(gb, I, V(0, 0.01, 0.1), 0.035, C_CROW);
    var w = [[0.04, 0.06], [0.2, 0.12], [0.42, 0.02], [0.34, -0.06], [0.27, -0.02], [0.2, -0.12], [0.12, -0.05], [0.04, -0.08]];
    var pos = [];
    for (var s = -1; s <= 1; s += 2) {
      for (var i = 1; i < w.length - 1; i++) {
        pos.push(s * 0.03, 0, 0.0, s * w[i][0], 0, w[i][1], s * w[i + 1][0], 0, w[i + 1][1]);
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    gb.add(g, I, C_CROW);
    return gb.geo();
  };
  function slitGeo(w, h) {
    var hs = h - w * 0.75, s = new T.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, hs);
    s.quadraticCurveTo(w / 2, hs + w * 0.55, 0, h);
    s.quadraticCurveTo(-w / 2, hs + w * 0.55, -w / 2, hs);
    s.lineTo(-w / 2, 0);
    var g = new T.ShapeGeometry(s, 8), uv = g.attributes.uv, p = g.attributes.position;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, p.getY(i) / h);
    return g;
  }

  // ---------------------------------------------------------------------------------------------
  // Canvas-drawn textures for props
  // ---------------------------------------------------------------------------------------------
  var CTEX = {};
  function ctex(name) {
    if (!CTEX[name]) CTEX[name] = DRAW[name]();
    return CTEX[name];
  }
  var DRAW = {};
  // two tattered banners side by side: crimson with a tarnished sigil, black with a blood sigil
  DRAW.banner = function () {
    var W = 512, H = 512, cv = canvas(W, H), g = cv.getContext('2d'), R = mulberry(404);
    for (var v = 0; v < 2; v++) {
      var x0 = v * 256, cloth = v ? [20, 17, 20] : [92, 10, 14], sig = v ? '#6e0c0c' : '#8a6a2c';
      g.save();
      g.beginPath();
      // ragged outline: straight top, frayed sides, deep tongues at the bottom
      g.moveTo(x0 + 10, 0); g.lineTo(x0 + 246, 0);
      for (var y = 0; y < 420; y += 12) g.lineTo(x0 + 246 - R() * 6, y);
      var tongues = 4 + (R() * 2 | 0);
      for (var t = tongues; t >= 0; t--) {
        var tx = x0 + 10 + 236 * t / tongues;
        g.lineTo(tx + 6, 420 + R() * 30);
        if (t > 0) { g.lineTo(tx - 236 / tongues / 2, 470 + R() * 40); }
      }
      for (y = 420; y > 0; y -= 12) g.lineTo(x0 + 10 + R() * 6, y);
      g.closePath();
      g.clip();
      for (var x = 0; x < 256; x++) {
        var fold = 0.75 + 0.25 * Math.sin(x / 256 * Math.PI * 5 + 0.7) + (R() - 0.5) * 0.06;
        g.fillStyle = 'rgb(' + (cloth[0] * fold | 0) + ',' + (cloth[1] * fold | 0) + ',' + (cloth[2] * fold | 0) + ')';
        g.fillRect(x0 + x, 0, 1, H);
      }
      // grime towards the bottom
      var gr = g.createLinearGradient(0, 200, 0, 512);
      gr.addColorStop(0, 'rgba(10,6,4,0)'); gr.addColorStop(1, 'rgba(10,6,4,0.75)');
      g.fillStyle = gr; g.fillRect(x0, 0, 256, H);
      // border
      g.strokeStyle = sig; g.globalAlpha = 0.6; g.lineWidth = 5;
      g.strokeRect(x0 + 22, 14, 212, 380);
      g.globalAlpha = 1;
      // sigil: a thorned ring around a blade pointing down, a drop beneath
      var cx = x0 + 128, cy = 170;
      g.strokeStyle = sig; g.fillStyle = sig; g.lineWidth = 9;
      g.beginPath(); g.arc(cx, cy, 70, 0, Math.PI * 2); g.stroke();
      for (var k = 0; k < 14; k++) {
        var a = k / 14 * Math.PI * 2;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66);
        g.lineTo(cx + Math.cos(a + 0.12) * 92, cy + Math.sin(a + 0.12) * 92);
        g.lineTo(cx + Math.cos(a + 0.2) * 70, cy + Math.sin(a + 0.2) * 70);
        g.fill();
      }
      g.beginPath();
      g.moveTo(cx - 9, cy - 110); g.lineTo(cx + 9, cy - 110); g.lineTo(cx + 9, cy + 40); g.lineTo(cx, cy + 80); g.lineTo(cx - 9, cy + 40);
      g.closePath(); g.fill();
      g.fillRect(cx - 40, cy - 70, 80, 12);
      g.beginPath(); g.arc(cx, cy + 128, 15, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(cx - 14, cy + 122); g.lineTo(cx, cy + 92); g.lineTo(cx + 14, cy + 122); g.fill();
      // holes and wear
      g.globalCompositeOperation = 'destination-out';
      for (k = 0; k < 5; k++) {
        g.beginPath();
        var hx = x0 + 30 + R() * 196, hy = 60 + R() * 380, hr = 6 + R() * 12;
        g.ellipse(hx, hy, hr, hr * (0.5 + R()), R() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      // dried blood splashed on the cloth
      g.fillStyle = 'rgba(40,2,2,0.7)';
      for (k = 0; k < 30; k++) { g.beginPath(); g.arc(x0 + 60 + R() * 140, 260 + R() * 200, 1 + R() * 6, 0, Math.PI * 2); g.fill(); }
      g.restore();
    }
    return canvasTex(cv, true);
  };
  // a cobweb across a ceiling corner: triangle with corners at (0,1), (1,1), (0.5,0) in uv
  DRAW.web = function () {
    var S = 256, cv = canvas(S, S), g = cv.getContext('2d'), R = mulberry(505);
    var cx = S * 0.5, cy = S * 0.42;
    g.strokeStyle = 'rgba(230,230,235,0.85)';
    g.lineWidth = 1.2;
    var anchors = [], k;
    for (k = 0; k < 13; k++) {
      var a = -Math.PI / 2 + k / 13 * Math.PI * 2;
      anchors.push([cx + Math.cos(a) * 200, cy + Math.sin(a) * 200]);
    }
    anchors.forEach(function (p) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(p[0], p[1]); g.stroke(); });
    for (var r = 8; r < 170; r += 7 + R() * 6) {
      g.beginPath();
      for (k = 0; k <= anchors.length; k++) {
        var q = anchors[k % anchors.length], f = r / 200;
        var x = cx + (q[0] - cx) * f, y = cy + (q[1] - cy) * f;
        if (k === 0) g.moveTo(x, y);
        else {
          var p0 = anchors[(k - 1) % anchors.length], mx = cx + ((p0[0] + q[0]) / 2 - cx) * f * 0.9, my = cy + ((p0[1] + q[1]) / 2 - cy) * f * 0.9;
          g.quadraticCurveTo(mx, my, x, y);
        }
      }
      g.globalAlpha = 0.35 + R() * 0.5;
      g.stroke();
    }
    g.globalAlpha = 1;
    // keep it inside the triangle: (0,0)-(S,0) top in canvas = v 1, apex at bottom middle
    g.globalCompositeOperation = 'destination-in';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(S, 0); g.lineTo(S / 2, S); g.closePath(); g.fill();
    var t = canvasTex(cv, true);
    return t;
  };
  // window slit: soft glow with an iron cross, greyscale (tinted by the material)
  DRAW.slit = function () {
    var W = 64, H = 256, cv = canvas(W, H), g = cv.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#7a7a7a'); gr.addColorStop(0.6, '#d8d8d8'); gr.addColorStop(1, '#ffffff');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    var gx = g.createLinearGradient(0, 0, W, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0.55)'); gx.addColorStop(0.5, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = gx; g.fillRect(0, 0, W, H);
    g.fillStyle = '#080808';
    g.fillRect(W / 2 - 3, 0, 6, H);
    g.fillRect(0, H * 0.38, W, 6);
    g.fillRect(0, H * 0.72, W, 6);
    return canvasTex(cv, true);
  };
  // rose window: crimson glass in stone tracery
  DRAW.rose = function () {
    var S = 512, cv = canvas(S, S), g = cv.getContext('2d'), R = mulberry(606), c = S / 2, k;
    function glass(x, y, r, base) {
      for (var i = 0; i < 4; i++) {
        var gr = g.createRadialGradient(x, y, 0, x, y, r);
        var l = 0.65 + R() * 0.5;
        gr.addColorStop(0, 'rgb(' + Math.min(255, base[0] * l * 1.3 | 0) + ',' + (base[1] * l | 0) + ',' + (base[2] * l | 0) + ')');
        gr.addColorStop(1, 'rgb(' + (base[0] * l * 0.55 | 0) + ',' + (base[1] * 0.4 | 0) + ',' + (base[2] * 0.5 | 0) + ')');
        g.fillStyle = gr;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
    g.fillStyle = '#120d0c';
    g.beginPath(); g.arc(c, c, 252, 0, Math.PI * 2); g.fill();
    glass(c, c, 236, [150, 12, 14]);
    // jewel pieces between petals
    for (k = 0; k < 24; k++) {
      var a = k / 24 * Math.PI * 2;
      glass(c + Math.cos(a) * 212, c + Math.sin(a) * 212, 20, k % 2 ? [120, 10, 40] : [200, 30, 18]);
    }
    for (k = 0; k < 12; k++) {
      var b = k / 12 * Math.PI * 2 + Math.PI / 12;
      glass(c + Math.cos(b) * 132, c + Math.sin(b) * 132, 50, k % 3 === 0 ? [90, 8, 30] : [210, 24, 18]);
    }
    glass(c, c, 62, [235, 60, 25]);
    // lead lines in the glass
    g.strokeStyle = 'rgba(15,8,8,0.9)'; g.lineWidth = 2;
    for (k = 0; k < 90; k++) {
      var a1 = R() * 6.283, r1 = 70 + R() * 160, a2 = a1 + (R() - 0.5) * 0.5, r2 = r1 + (R() - 0.5) * 60;
      g.beginPath(); g.moveTo(c + Math.cos(a1) * r1, c + Math.sin(a1) * r1); g.lineTo(c + Math.cos(a2) * r2, c + Math.sin(a2) * r2); g.stroke();
    }
    // stone tracery
    g.strokeStyle = '#1c1715'; g.lineWidth = 11;
    g.beginPath(); g.arc(c, c, 244, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(c, c, 186, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(c, c, 66, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 8;
    for (k = 0; k < 12; k++) {
      var d = k / 12 * Math.PI * 2 + Math.PI / 12;
      g.beginPath(); g.arc(c + Math.cos(d) * 132, c + Math.sin(d) * 132, 52, 0, Math.PI * 2); g.stroke();
      var e = k / 12 * Math.PI * 2;
      g.beginPath(); g.moveTo(c + Math.cos(e) * 66, c + Math.sin(e) * 66); g.lineTo(c + Math.cos(e) * 244, c + Math.sin(e) * 244); g.stroke();
    }
    g.lineWidth = 6;
    for (k = 0; k < 24; k++) {
      var f = k / 24 * Math.PI * 2;
      g.beginPath(); g.arc(c + Math.cos(f) * 212, c + Math.sin(f) * 212, 22, 0, Math.PI * 2); g.stroke();
    }
    // a six-petal rosette in the middle
    for (k = 0; k < 6; k++) {
      var h = k / 6 * Math.PI * 2;
      g.beginPath(); g.ellipse(c + Math.cos(h) * 30, c + Math.sin(h) * 30, 26, 11, h, 0, Math.PI * 2); g.stroke();
    }
    // grime
    for (k = 0; k < 400; k++) {
      g.fillStyle = 'rgba(0,0,0,' + (R() * 0.25) + ')';
      g.beginPath(); g.arc(c + (R() - 0.5) * 480, c + (R() - 0.5) * 480, 4 + R() * 20, 0, Math.PI * 2); g.fill();
    }
    g.globalCompositeOperation = 'destination-in';
    g.beginPath(); g.arc(c, c, 252, 0, Math.PI * 2); g.fill();
    return canvasTex(cv, true);
  };
  // a splash of blood for floors
  DRAW.blood = function () {
    var S = 256, cv = canvas(S, S), g = cv.getContext('2d'), R = mulberry(707), k;
    function blob(x, y, r, a) {
      var gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(70,3,3,' + a + ')'); gr.addColorStop(0.75, 'rgba(55,2,2,' + a + ')'); gr.addColorStop(1, 'rgba(40,1,1,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    blob(128, 128, 62, 0.95);
    for (k = 0; k < 14; k++) { var a = R() * 6.283, d = 30 + R() * 50; blob(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 14 + R() * 26, 0.9); }
    for (k = 0; k < 60; k++) { var b = R() * 6.283, e = 70 + R() * 50; blob(128 + Math.cos(b) * e, 128 + Math.sin(b) * e, 1.5 + R() * 5, 0.85); }
    for (k = 0; k < 5; k++) {
      var c2 = R() * 6.283;
      g.strokeStyle = 'rgba(50,2,2,0.8)'; g.lineWidth = 3 + R() * 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(128 + Math.cos(c2) * 50, 128 + Math.sin(c2) * 50); g.lineTo(128 + Math.cos(c2) * 115, 128 + Math.sin(c2) * 115); g.stroke();
    }
    return canvasTex(cv, true);
  };

  // ---------------------------------------------------------------------------------------------
  // Flames and glows (one draw call), embers, drifting ash
  // ---------------------------------------------------------------------------------------------
  var FLAME_VERT = [
    'attribute vec3 aCenter;',
    'attribute vec2 aCorner;',
    'attribute vec4 aData;',
    'attribute vec3 aColor;',
    'uniform float uTime;',
    'uniform vec2 uWind;',
    'varying vec2 vUv;',
    'varying vec4 vData;',
    'varying vec3 vColor;',
    'varying float vFade;',
    'void main() {',
    '	vUv = aCorner; vData = aData; vColor = aColor;',
    '	float w = aData.x; float hgt = aData.y; float seed = aData.z; float type = aData.w;',
    '	vec4 mv; float lkNear = 1.0;',
    '	if ( type < 0.5 ) {',
    '		float fl = 1.0 + 0.14 * sin( uTime * 10.0 + seed * 17.0 ) + 0.08 * sin( uTime * 23.0 + seed * 5.0 );',
    '		vec3 toCam = cameraPosition - aCenter;',
    '		vec3 right = normalize( vec3( toCam.z, 0.0, - toCam.x ) + vec3( 1e-5, 0.0, 0.0 ) );',
    '		float y = aCorner.y;',
    '		vec3 p = aCenter + right * aCorner.x * w + vec3( 0.0, y * hgt * fl, 0.0 );',
    '		p.xz += uWind * y * y * hgt * 0.3 * ( 0.7 + 0.3 * sin( uTime * 3.0 + seed * 9.0 ) );',
    '		mv = viewMatrix * vec4( p, 1.0 );',
    '	} else {',
    '		mv = viewMatrix * vec4( aCenter, 1.0 );',
    '		float pul = 1.0 + 0.07 * sin( uTime * 7.0 + seed * 11.0 ) + 0.04 * sin( uTime * 17.0 + seed );',
    '		mv.xy += aCorner * w * pul;',
    '		lkNear = smoothstep( 0.4, 1.8, - mv.z );',   // a glow behind the eye or around it would cover the whole view
    '		mv.z += max( min( min( w * 0.5, 0.26 ), - mv.z - 0.15 ), 0.0 );',
    '	}',
    '	vFade = exp( - ( type < 0.5 ? 0.004 : 0.01 ) * length( mv.xyz ) ) * lkNear;',
    '	gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var FLAME_FRAG = [
    'uniform float uTime;',
    'varying vec2 vUv;',
    'varying vec4 vData;',
    'varying vec3 vColor;',
    'varying float vFade;',
    'float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }',
    'float n2( vec2 p ) { vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );',
    '	return mix( mix( h21( i ), h21( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h21( i + vec2( 0.0, 1.0 ) ), h21( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }',
    'void main() {',
    '	float seed = vData.z; float type = vData.w;',
    '	vec3 col;',
    '	if ( type < 0.5 ) {',
    '		float y = vUv.y;',
    '		float x = vUv.x;',
    '		float t = uTime * 3.0;',
    '		float nA = n2( vec2( x * 2.5 + seed * 7.0, y * 3.0 - t * 1.7 ) );',
    '		float nB = n2( vec2( x * 5.0 - seed * 3.0, y * 6.5 - t * 2.9 ) );',
    '		x += ( nA - 0.5 ) * 0.8 * y;',
    '		float prof = pow( clamp( y * 1.4, 0.0, 1.0 ), 0.5 ) * pow( clamp( 1.0 - y, 0.0, 1.0 ), 0.9 ) * 1.25;',
    '		float body = 1.0 - smoothstep( prof * 0.45, prof + 0.02, abs( x ) );',
    '		body *= smoothstep( 0.0, 0.07, y );',
    '		float tongues = smoothstep( 0.3, 0.75, nB + ( 1.0 - y ) * 0.7 );',
    '		float a = body * mix( 1.0, tongues, smoothstep( 0.25, 0.9, y ) );',
    '		float core = ( 1.0 - smoothstep( prof * 0.05, prof * 0.5, abs( x ) ) ) * ( 1.0 - smoothstep( 0.2, 0.55, y ) ) * smoothstep( 0.02, 0.12, y );',
    '		col = mix( vec3( 0.85, 0.16, 0.02 ), vec3( 1.0, 0.55, 0.12 ), smoothstep( 0.0, 0.7, a ) );',
    '		col = mix( col, vec3( 1.0, 0.9, 0.62 ), core );',
    '		col *= a * 1.5 * vColor;',
    '	} else {',
    '		float r = length( vUv );',
    '		float g = ( exp( - r * r * 9.0 ) * 0.55 + exp( - r * 3.5 ) * 0.45 ) * ( 1.0 - smoothstep( 0.45, 1.0, r ) );',
    '		col = vColor * g;',
    '	}',
    '	gl_FragColor = vec4( col * vFade, 1.0 );',
    '}'
  ].join('\n');

  var EMBER_VERT = [
    'attribute vec4 aSeed;',
    'uniform float uTime;',
    'uniform float uPx;',
    'uniform vec2 uWind;',
    'varying float vA;',
    'void main() {',
    '	float life = 1.6 + aSeed.x * 2.4;',
    '	float ph = fract( uTime / life + aSeed.y );',
    '	vec3 p = position;',
    '	float rise = ph * ( 1.0 + aSeed.w * 1.8 );',
    '	p.y += rise;',
    '	p.x += sin( uTime * ( 1.3 + aSeed.z ) + aSeed.y * 30.0 ) * 0.2 * ph + uWind.x * rise * 0.5;',
    '	p.z += cos( uTime * ( 1.1 + aSeed.x ) + aSeed.z * 30.0 ) * 0.2 * ph + uWind.y * rise * 0.5;',
    '	vec4 mv = viewMatrix * vec4( p, 1.0 );',
    '	gl_PointSize = max( 1.5, ( 0.016 + aSeed.w * 0.02 ) * uPx / max( - mv.z, 0.1 ) );',
    '	vA = ( 1.0 - ph ) * smoothstep( 0.0, 0.08, ph ) * ( 0.55 + 0.45 * sin( uTime * 19.0 + aSeed.z * 50.0 ) );',
    '	vA *= exp( - 0.01 * length( mv.xyz ) ) * smoothstep( 0.4, 1.6, - mv.z );',
    '	gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var EMBER_FRAG = [
    'varying float vA;',
    'void main() {',
    '	float r = length( gl_PointCoord - 0.5 );',
    '	float g = smoothstep( 0.5, 0.0, r );',
    '	gl_FragColor = vec4( vec3( 1.0, 0.42, 0.08 ) * g * vA * 1.8, 1.0 );',
    '}'
  ].join('\n');
  var ASH_VERT = [
    'attribute vec4 aSeed;',
    'uniform float uTime;',
    'uniform float uPx;',
    'uniform vec3 uCam;',
    'uniform vec2 uWind;',
    'varying float vA;',
    'void main() {',
    '	float B = 26.0;',
    '	vec3 p = position * B;',
    '	p += vec3( uWind.x * 0.6, - 0.22 - aSeed.x * 0.25, uWind.y * 0.6 ) * uTime;',
    '	p.x += sin( uTime * 0.4 + aSeed.y * 20.0 ) * 0.7;',
    '	p.z += cos( uTime * 0.33 + aSeed.z * 20.0 ) * 0.7;',
    '	p.y += sin( uTime * 0.5 + aSeed.x * 20.0 ) * 0.3;',
    '	p = mod( p - uCam + B * 0.5, B ) - B * 0.5 + uCam;',
    '	vec4 mv = viewMatrix * vec4( p, 1.0 );',
    '	float dist = - mv.z;',
    '	gl_PointSize = max( 1.0, ( 0.01 + aSeed.w * 0.018 ) * uPx / max( dist, 0.1 ) );',
    '	vA = smoothstep( 0.4, 1.5, dist ) * ( 1.0 - smoothstep( 8.0, 12.5, dist ) ) * ( 0.18 + 0.3 * aSeed.w );',
    '	gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var ASH_FRAG = [
    'varying float vA;',
    'void main() {',
    '	float r = length( gl_PointCoord - 0.5 );',
    '	float g = smoothstep( 0.5, 0.15, r );',
    '	gl_FragColor = vec4( vec3( 0.5, 0.53, 0.6 ) * g * vA, 1.0 );',
    '}'
  ].join('\n');

  // fx list entries: [x, y, z (three.js), width, height, seed, type, r, g, b]
  function buildFlames(list) {
    var n = list.length, pos = new Float32Array(n * 4 * 3), cen = new Float32Array(n * 4 * 3), cor = new Float32Array(n * 4 * 2);
    var dat = new Float32Array(n * 4 * 4), col = new Float32Array(n * 4 * 3), idx = [];
    var corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]], cornersG = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (var i = 0; i < n; i++) {
      var f = list[i], cs = f[6] < 0.5 ? corners : cornersG;
      for (var k = 0; k < 4; k++) {
        var v = i * 4 + k;
        pos[v * 3] = f[0]; pos[v * 3 + 1] = f[1]; pos[v * 3 + 2] = f[2];
        cen[v * 3] = f[0]; cen[v * 3 + 1] = f[1]; cen[v * 3 + 2] = f[2];
        cor[v * 2] = cs[k][0]; cor[v * 2 + 1] = cs[k][1];
        dat[v * 4] = f[3]; dat[v * 4 + 1] = f[4]; dat[v * 4 + 2] = f[5]; dat[v * 4 + 3] = f[6];
        col[v * 3] = f[7]; col[v * 3 + 1] = f[8]; col[v * 3 + 2] = f[9];
      }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aCenter', new T.BufferAttribute(cen, 3));
    g.setAttribute('aCorner', new T.BufferAttribute(cor, 2));
    g.setAttribute('aData', new T.BufferAttribute(dat, 4));
    g.setAttribute('aColor', new T.BufferAttribute(col, 3));
    g.setIndex(idx);
    var m = new T.ShaderMaterial({
      vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, uniforms: { uTime: U.time, uWind: U.wind },
      blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide
    });
    var mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    return mesh;
  }
  function buildEmbers(list) {
    var n = list.length, pos = new Float32Array(n * 3), sd = new Float32Array(n * 4), R = mulberry(818);
    for (var i = 0; i < n; i++) {
      var e = list[i];
      pos[i * 3] = e[0] + (R() - 0.5) * e[3]; pos[i * 3 + 1] = e[1]; pos[i * 3 + 2] = e[2] + (R() - 0.5) * e[3];
      sd[i * 4] = R(); sd[i * 4 + 1] = R(); sd[i * 4 + 2] = R(); sd[i * 4 + 3] = R();
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new T.BufferAttribute(sd, 4));
    var m = new T.ShaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, uniforms: { uTime: U.time, uPx: U.px, uWind: U.wind },
      blending: T.AdditiveBlending, transparent: true, depthWrite: false
    });
    var p = new T.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 11;
    return p;
  }
  function buildAsh() {
    var n = 1400, pos = new Float32Array(n * 3), sd = new Float32Array(n * 4), R = mulberry(919);
    for (var i = 0; i < n; i++) {
      pos[i * 3] = R(); pos[i * 3 + 1] = R(); pos[i * 3 + 2] = R();
      sd[i * 4] = R(); sd[i * 4 + 1] = R(); sd[i * 4 + 2] = R(); sd[i * 4 + 3] = R();
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new T.BufferAttribute(sd, 4));
    var m = new T.ShaderMaterial({
      vertexShader: ASH_VERT, fragmentShader: ASH_FRAG, uniforms: { uTime: U.time, uPx: U.px, uWind: U.wind, uCam: U.cam },
      blending: T.AdditiveBlending, transparent: true, depthWrite: false
    });
    var p = new T.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 12;
    return p;
  }

  // ---------------------------------------------------------------------------------------------
  // dress(): place everything from the layout data
  // ---------------------------------------------------------------------------------------------
  var FX = [], EMB = [], FIRES = [], INST = {}, WEBS = [], BEAMS = [], SWAY = [], BATS = null, SLIT_IN_MAT = null, ROSE_MATS = [];
  var FIRE_SPEC = {
    torch: { c: [1.0, 0.46, 0.17], i: 1.5, d: 7.5, fl: 1 },
    brazier: { c: [1.0, 0.40, 0.12], i: 2.1, d: 9.5, fl: 0.8 },
    chand: { c: [1.0, 0.55, 0.26], i: 1.8, d: 10, fl: 0.4 },
    candles: { c: [1.0, 0.5, 0.22], i: 0.7, d: 4.5, fl: 0.5 },
    heal: { c: [0.35, 1.0, 0.5], i: 0.45, d: 4.5, fl: 0.15 },
    rose: { c: [1.0, 0.09, 0.06], i: 1.0, d: 10, fl: 0.15 }
  };
  var RD = null; // seeded random for placement

  function put(name, m, inside, color, variant) { (INST[name] = INST[name] || []).push({ m: m, inside: inside || 0, color: color || null, v: variant || 0 }); }
  // matrix at layout (x, y, z) with local +z turned to layout direction (nx, ny)
  function Mface(x, y, z, nx, ny, sx, sy, sz) {
    return M(x, z, -y, 0, Math.atan2(nx, -ny), 0, sx === undefined ? 1 : sx, sy, sz);
  }
  function addFire(p3, kind, A) {
    var s = FIRE_SPEC[kind];
    FIRES.push({ x: p3.x, y: p3.y, z: p3.z, c: s.c, i: s.i, d: s.d, fl: s.fl, ph: RD() * 100, area: A ? A.idx : -1 });
  }
  function flame(p3, w, h, glowSize, glowCol, embers) {
    FX.push([p3.x, p3.y, p3.z, w, h, RD(), 0, 1, 1, 1]);
    if (glowSize > 0) FX.push([p3.x, p3.y + h * 0.35, p3.z, glowSize, 0, RD(), 1, glowCol[0], glowCol[1], glowCol[2]]);
    for (var k = 0; k < (embers || 0); k++) EMB.push([p3.x, p3.y + h * 0.5, p3.z, w * 1.5]);
  }

  // --- wall slots ---------------------------------------------------------------------------
  // from: how high above the floor the thing begins; lower furniture may stand beneath it
  function edgeFree(e, s0, s1, face, from) {
    if (e.free || s0 < 0.35 || s1 > e.len - 0.35) return false;
    var i;
    if (face === 'in') {
      for (i = 0; i < e.shut.length; i++) if (s1 > e.shut[i][0] && s0 < e.shut[i][1] && e.shut[i][2] > (from || 0)) return false;
      if (!e.A.roof) {   // a courtyard's wall is the outside of a building: mind its windows and buttresses
        var mid = (s0 + s1) / 2, z = e.A.floor;
        if (AN.holes.some(function (h) { var x = e.ax + e.dx * mid - h.x, y = e.ay + e.dy * mid - h.y; return h.z0 < z + 5 && h.z1 > z && Math.abs(x * e.nx + y * e.ny) < 1.3 && Math.abs(x * e.dx + y * e.dy) < (s1 - s0) / 2 + h.half + 0.1; })) return false;
      }
    }
    for (i = 0; i < e.open.length; i++) { var o = e.open[i]; if (s1 > o.s - o.keep && s0 < o.s + o.keep) return false; }
    var used = face === 'out' ? e.usedOut : e.usedIn;
    for (i = 0; i < used.length; i++) if (s1 > used[i][0] && s0 < used[i][1]) return false;
    return true;
  }
  function claim(e, s0, s1, face) { (face === 'out' ? e.usedOut : e.usedIn).push([s0, s1]); }
  function spotNear(e, s, half, face, range, from) {
    for (var d = 0; d <= range; d += 0.25) {
      if (edgeFree(e, s - d - half, s - d + half, face, from)) return s - d;
      if (d > 0 && edgeFree(e, s + d - half, s + d + half, face, from)) return s + d;
    }
    return null;
  }
  function onEdge(e, s, inset) { return [e.ax + e.dx * s + e.nx * (inset || 0), e.ay + e.dy * s + e.ny * (inset || 0)]; }
  // evenly spaced free spots along walls; fn(e, s) for each
  function series(A, spacing, half, face, minH, fn, opts) {
    opts = opts || {};
    if (A.height < minH) return;
    A.edges.forEach(function (e, ei) {
      if (e.len < 2 * half + 0.8) return;
      var n = Math.round(e.len / spacing);
      if (n < 1) { if (!opts.atLeastOne || (opts.alternate && (ei & 1))) return; n = 1; }
      for (var k = 0; k < n; k++) {
        var s = (k + 0.5) * e.len / n;
        var s2 = spotNear(e, s, half, face, Math.min(spacing * 0.35, e.len / 2), opts.from);
        if (s2 === null) continue;
        if (opts.test && !opts.test(e, s2)) continue;
        claim(e, s2 - half, s2 + half, face);
        if (opts.both) claim(e, s2 - half, s2 + half, face === 'out' ? 'in' : 'out');
        fn(e, s2);
      }
    });
  }
  function cornerSpot(c, r) {
    if (!c.convex || c.used) return null;
    var e0 = c.ePrev, e1 = c.eNext, i, o;
    if (e0.free || e1.free || e0.len < 2 * r + 0.4 || e1.len < 2 * r + 0.4) return null;
    for (i = 0; i < e0.shut.length; i++) if (e0.shut[i][1] > e0.len - 2 * r - 0.3) return null;
    for (i = 0; i < e1.shut.length; i++) if (e1.shut[i][0] < 2 * r + 0.3) return null;
    for (i = 0; i < e0.open.length; i++) { o = e0.open[i]; if (o.s + o.keep > e0.len - 2 * r - 0.3) return null; }
    for (i = 0; i < e1.open.length; i++) { o = e1.open[i]; if (o.s - o.keep < 2 * r + 0.3) return null; }
    var d = 1 + (e0.nx * e1.nx + e0.ny * e1.ny);
    if (d < 0.35) return null;
    return [c.x + (e0.nx + e1.nx) * r / d, c.y + (e0.ny + e1.ny) * r / d];
  }
  function corners(A, r, count, fn) {
    var list = A.corners.filter(function (c) { return cornerSpot(c, r); });
    // spread out: take every other corner first
    list.sort(function (a, b) { return hh(hashStr(A.id), a.x * 13 + a.y * 7) - hh(hashStr(A.id), b.x * 13 + b.y * 7); });
    var got = 0;
    for (var i = 0; i < list.length && got < count; i++) {
      var p = cornerSpot(list[i], r);
      if (!p) continue;
      list[i].used = true;
      fn(p, list[i]);
      got++;
    }
  }
  function clipLine(poly, px, py, dx, dy) {
    var lo = -1e9, hi = 1e9;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1];
      var den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      var t = ((a[0] - px) * ey - (a[1] - py) * ex) / den, u = ((a[0] - px) * dy - (a[1] - py) * dx) / den;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      if (t > 1e-6 && t < hi) hi = t;
      if (t < -1e-6 && t > lo) lo = t;
    }
    return lo > -1e8 && hi < 1e8 ? [lo, hi] : null;
  }
  function longAxis(A) {
    var best = null;
    A.edges.forEach(function (e) { if (!best || e.len > best.len) best = e; });
    return best;
  }

  // --- props ----------------------------------------------------------------------------------
  function torch(A, e, s, z, inside) {
    var p = onEdge(e, s, 0.05), m = Mface(p[0], p[1], z, e.nx, e.ny);   // clear of the thin wall
    put('torch', m, inside);
    var tip = V(TORCH_TIP[0], TORCH_TIP[1], TORCH_TIP[2]).applyMatrix4(m);
    flame(tip.clone().setY(tip.y - 0.03), 0.1, 0.36, 0.95, [0.32, 0.12, 0.03], 3);
    addFire(tip.clone().setY(tip.y + 0.25), 'torch', A);
  }
  function brazier(A, p, inside) {
    put('brazier', M(p[0], A.floor, -p[1], 0, RD() * 6, 0), inside);
    put('coal', M(p[0], A.floor + 1.0, -p[1], -Math.PI / 2, 0, RD() * 6), 0);
    var c = V(p[0], A.floor + 1.02, -p[1]);
    FX.push([c.x + 0.08, c.y, c.z, 0.2, 0.62, RD(), 0, 1, 1, 1]);
    FX.push([c.x - 0.1, c.y, c.z + 0.05, 0.17, 0.5, RD(), 0, 1, 1, 1]);
    FX.push([c.x, c.y, c.z - 0.1, 0.15, 0.44, RD(), 0, 1, 1, 1]);
    FX.push([c.x, c.y + 0.35, c.z, 1.9, 0, RD(), 1, 0.36, 0.13, 0.03]);
    for (var k = 0; k < 16; k++) EMB.push([c.x, c.y + 0.2, c.z, 0.5]);
    addFire(V(c.x, c.y + 0.6, c.z), 'brazier', A);
  }
  function candles(x, y, z, count, rad, inside, A, withFire) {
    for (var k = 0; k < count; k++) {
      var a = RD() * 6.283, r = Math.sqrt(RD()) * rad, h = 0.08 + RD() * 0.4;
      var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r, s = 0.8 + RD() * 0.6;
      var red = RD() < 0.2, t = 0.75 + RD() * 0.35;
      put('candle', M(px, z, -py, 0, 0, 0, s, h, s), inside, red ? [0.2, 0.012, 0.012] : [C_WAX[0] * t, C_WAX[1] * t, C_WAX[2] * t]);
      FX.push([px, z + h, -py, 0.022, 0.075, RD(), 0, 0.9, 0.9, 0.9]);
      if (k % 3 === 0) FX.push([px, z + h + 0.04, -py, 0.22, 0, RD(), 1, 0.10, 0.045, 0.012]);
    }
    if (withFire) addFire(V(x, z + 0.7, -y), 'candles', A);
  }
  function bloodDecal(x, y, z, size, inside) {
    put('blood', M(x, z + 0.012 + RD() * 0.004, -y, -Math.PI / 2, 0, RD() * 6.283, size, size, 1), inside || 0);
  }
  function bones(p, z, inside) {
    put(RD() < 0.5 ? 'bones1' : 'bones2', M(p[0], z, -p[1], 0, RD() * 6.283, 0, 0.9 + RD() * 0.3), inside);
  }
  function banner(A, e, s, top, len, inside, offset) {
    var p = onEdge(e, s, offset || 0.07), w = 1.1 + RD() * 0.35;
    put('banner', Mface(p[0], p[1], top, e.nx, e.ny, w, len, 1), inside, null, RD() < 0.6 ? 0 : 1);
    put('rod', Mface(p[0], p[1], top + 0.03, e.nx, e.ny, w + 0.25, 1, 1), inside);
  }
  function hangCage(p3, yaw, inside, amp) {
    put('cage', M(p3.x, p3.y, p3.z, 0, yaw, 0), inside);
    SWAY.push({ q: INST.cage[INST.cage.length - 1], x: p3.x, y: p3.y, z: p3.z, yaw: yaw, ph: RD() * 10, amp: amp || 1 });
  }
  function hangCorpse(p3, yaw, inside) {
    put('corpse', M(p3.x, p3.y, p3.z, 0, yaw, 0), inside);
    SWAY.push({ q: INST.corpse[INST.corpse.length - 1], x: p3.x, y: p3.y, z: p3.z, yaw: yaw, ph: RD() * 10, amp: 0.6 });
  }
  function webs(A) {
    if (!A.roof) return;
    var zc = A.floor + A.height - 0.02;
    A.corners.forEach(function (c) {
      if (!c.convex || c.ePrev.free || c.eNext.free || RD() < 0.15) return;
      var s = 0.6 + RD() * 0.6;
      if (c.ePrev.len < s + 0.2 || c.eNext.len < s + 0.2) return;
      var a = [c.x - c.ePrev.dx * s, c.y - c.ePrev.dy * s], b = [c.x + c.eNext.dx * s, c.y + c.eNext.dy * s];
      var inX = (c.ePrev.nx + c.eNext.nx) * 0.03, inY = (c.ePrev.ny + c.eNext.ny) * 0.03;
      WEBS.push([V(a[0], zc, -a[1]), V(b[0], zc, -b[1]), V(c.x + inX, zc - s * (0.9 + RD() * 0.4), -(c.y + inY))]);
    });
  }
  function beamsAcross(A, px, py, dx, dy, z) {
    if (window.CastleGothic && A.roof) return;
    var cl = clipLine(A.poly, px, py, dx, dy);
    if (!cl) return;
    var a = [px + dx * cl[0], py + dy * cl[0]], b = [px + dx * cl[1], py + dy * cl[1]];
    BEAMS.push([V(a[0], z, -a[1]), V(b[0], z, -b[1])]);
  }
  function slits(A, spacing) {
    if (!A.roof || A.height < 3 || window.CastleGothic) return;
    var narrow = A.role === 'hall', h = Math.min(narrow ? 1.0 : 1.5, A.height - 1.8), w = narrow ? 0.2 : 0.3;
    var z0 = A.floor + Math.max(narrow ? 1.6 : 1.2, A.height * 0.34);
    if (h < 0.8) return;
    series(A, spacing, 0.45, 'out', 3, function (e, s) {
      var p = onEdge(e, s);
      put('slitOut', Mface(p[0] - e.nx * 0.03, p[1] - e.ny * 0.03, z0, -e.nx, -e.ny, w, h, 1), 0);
      put('slitIn', Mface(p[0] + e.nx * 0.03, p[1] + e.ny * 0.03, z0, e.nx, e.ny, w, h, 1), 0);
      FX.push([p[0] - e.nx * 0.35, z0 + h * 0.45, -(p[1] - e.ny * 0.35), 1.1, 0, RD(), 1, 0.2, 0.075, 0.015]);
    }, { both: true, test: function (e, s) { return edgeFree(e, s - 0.45, s + 0.45, 'in') && openAir(e, s, z0 + h / 2, 1.6); } });
  }
  function roseWindow(A) {
    var e = null;
    A.edges.forEach(function (q) { if (q.ny > 0.9) e = q; });   // the south front
    if (!e) return;
    var rad = 2.7, s = e.len / 2, zc = A.floor + A.height - rad - 0.5, p = onEdge(e, s), o = onEdge(e, s, -e.t);
    ROSE_MATS.push([Mface(p[0] + e.nx * 0.03, p[1] + e.ny * 0.03, zc, e.nx, e.ny, rad, rad, 1), true]);
    ROSE_MATS.push([Mface(o[0] - e.nx * 0.03, o[1] - e.ny * 0.03, zc, -e.nx, -e.ny, rad, rad, 1), false]);
    FX.push([p[0] + e.nx * 0.5, zc, -(p[1] + e.ny * 0.5), rad * 2.4, 0, RD(), 1, 0.30, 0.012, 0.01]);
    FX.push([o[0] - e.nx * 0.5, zc, -(o[1] - e.ny * 0.5), rad * 2.0, 0, RD(), 1, 0.16, 0.008, 0.006]);
    var lp = onEdge(e, s, 1.4);
    addFire(V(lp[0], zc - rad * 0.5, -lp[1]), 'rose', A);
  }
  // candles and blood on every altar, sarcophagus and tomb
  function merlons(A, zTop) {
    if (window.CastleGothic) return;
    A.edges.forEach(function (e) {
      var n = Math.floor((e.len - 0.3) / 1.6);
      if (n < 1) return;
      for (var k = 0; k < n; k++) {
        var s = (k + 0.5) * e.len / n, bad = false;
        for (var i = 0; i < e.open.length; i++) if (Math.abs(s - e.open[i].s) < e.open[i].half + 0.65) bad = true;
        if (bad) continue;
        var x = e.ax + e.dx * s - e.nx * e.t / 2, y = e.ay + e.dy * s - e.ny * e.t / 2;
        if (blocked(x, y, zTop - 0.1, zTop + 0.9, 0.15, A)) continue;
        put('merlon', Mface(x, y, zTop + 0.37, e.nx, e.ny, 0.92, 0.75, 0.5), 0);
        if (RD() < 0.06) put('crow', M(x, zTop + 0.75, -y, 0, RD() * 6.283, 0, 1.1 + RD() * 0.3), 0);
      }
    });
  }
  function hangOutward(A, zTop) {
    // a gibbet on an arm, out over the drop, on the longest free edge whose outside is empty
    var done = 0;
    A.edges.slice().sort(function (a, b) { return b.len - a.len; }).forEach(function (e) {
      if (done >= 1 + (A.size > 120 ? 1 : 0)) return;
      var s = spotNear(e, e.len * (0.3 + RD() * 0.4), 0.5, 'out', e.len * 0.3);
      if (s === null) return;
      var p = onEdge(e, s, -e.t), hx = p[0] - e.nx * ARM_HOOK[2], hy = p[1] - e.ny * ARM_HOOK[2], hz = zTop + ARM_HOOK[1];
      if (blocked(hx, hy, hz - 2.5, hz + 0.3, 0.6, null)) return;
      claim(e, s - 0.5, s + 0.5, 'out'); claim(e, s - 0.3, s + 0.3, 'in');
      put('arm', Mface(p[0], p[1], zTop, -e.nx, -e.ny), 0);
      hangCage(V(hx, hz, -hy), RD() * 6.283, 0, 1.4);
      done++;
    });
  }
  function chainsFromCeiling(A, count, inside) {
    if (!A.roof || A.height < 3.3) return;
    var long = A.height >= 4.2;
    series(A, Math.max(3, A.edges.reduce(function (t, e) { return t + e.len; }, 0) / (count + 0.01)), 0.3, 'in', 3.3, function (e, s) {
      var p = onEdge(e, s, 0.6 + RD() * 0.4);
      put(long && RD() < 0.6 ? 'chainL' : 'chainS', M(p[0], A.floor + A.height, -p[1], 0, RD() * 6, 0), inside);
    }, {});
  }

  function dressRoom(A) {
    var role = A.role, inside = 1, R = RD, k;
    var torchZ = A.floor + Math.min(2.35, A.height - 0.9);
    if (A === AN.chapel) roseWindow(A);
    var spacing = role === 'greathall' ? 7 : 6.5;
    series(A, spacing, 0.5, 'in', 2.6, function (e, s) { torch(A, e, s, torchZ, inside); }, { atLeastOne: true, alternate: true, from: 1.6 });
    var grand = role === 'greathall', crypt = role === 'crypt', nBraz = grand ? 4 : (A === AN.chapel || A.parent ? 0 : 2);
    corners(A, 0.75, nBraz, function (p) { brazier(A, p, inside); });
    corners(A, 0.5, crypt ? 2 : 1, function (p) { bones(p, A.floor, inside); });
    corners(A, 0.45, A === AN.chapel ? 4 : 1, function (p) { candles(p[0], p[1], A.floor, A === AN.chapel ? 10 : 6, 0.3, inside, A, true); });
    if (crypt) series(A, 5, 0.6, 'in', 2.6, function (e, s) { bones(onEdge(e, s, 0.45), A.floor, inside); if (R() < 0.4) { var cq = onEdge(e, s + 0.3, 0.3); candles(cq[0], cq[1], A.floor, 4, 0.18, inside, A, R() < 0.5); } }, {});
    if (A.height >= 4 && !crypt) {
      var blen = Math.min(3.2, A.height - 1.9);
      series(A, window.CastleGothic ? 7 : 4.5, 0.75, 'in', 4, function (e, s) { banner(A, e, s, A.floor + A.height - 0.35, blen, inside); }, { from: A.height - 0.4 - blen });
    }
    if (A !== AN.chapel && !grand) {
      chainsFromCeiling(A, 3, inside);
      series(A, 7, 0.35, 'in', 2.6, function (e, s) {
        for (var q = -1; q <= 1; q += 2) {
          var p = onEdge(e, s + q * 0.25, 0.06);
          put('chainS', M(p[0], A.floor + 2.1, -p[1], 0, RD() * 3, 0), inside);
        }
      }, {});
    }
    if (grand) {
      var ax = longAxis(A), rn = runnerOf(A);
      if (rn && A.height >= CHAND_DROP + 3.2) {
        var c = rn[0], hl = rn[1][0];
        [-0.5, 0.5].forEach(function (f) {
          var x = c[0] + c[2] * hl * f, y = c[1] + c[3] * hl * f, top = A.floor + A.height, ring = top - CHAND_DROP;
          put('chandelier', M(x, top, -y, 0, RD(), 0), inside);
          for (var q = 0; q < 8; q++) {
            var a = q * Math.PI / 4, cx = x + Math.cos(a) * 0.9, cy = y - Math.sin(a) * 0.9, hgt = 0.18 + RD() * 0.1;
            put('candle', M(cx, ring + 0.06, -cy, 0, 0, 0, 1, hgt, 1), inside, [C_WAX[0], C_WAX[1], C_WAX[2]]);
            FX.push([cx, ring + 0.06 + hgt, -cy, 0.026, 0.085, RD(), 0, 1, 1, 1]);
          }
          FX.push([x, ring + 0.2, -y, 2.6, 0, RD(), 1, 0.2, 0.08, 0.02]);
          addFire(V(x, ring - 0.2, -y), 'chand', A);
        });
      }
      if (ax && A.height >= 4.7) {
        [0.3, 0.7].forEach(function (f) {
          var p = onEdge(ax, ax.len * f, 1.6);
          hangCage(V(p[0], A.floor + A.height, -p[1]), RD() * 6, inside, 0.5);
        });
      }
    }
    for (k = 0; k < 3; k++) {
      var e = A.edges[(R() * A.edges.length) | 0];
      if (e.len < 2) continue;
      var bp = onEdge(e, 0.6 + R() * (e.len - 1.2), 0.5 + R() * 0.8);
      if (floorFree(A, bp[0], bp[1], 0.6)) bloodDecal(bp[0], bp[1], A.floor, 0.6 + R() * 0.9, inside);
    }
    slits(A, 4.5);
    webs(A);
    if (A.height >= 3.6) {
      var la = longAxis(A);
      if (la) {
        var rn2 = runnerOf(A);
        var cx = rn2 ? rn2[0][0] : A.cx, cy = rn2 ? rn2[0][1] : A.cy, half = rn2 ? rn2[1][0] + 1.4 : la.len / 2;
        for (var t = -half + 1.3; t <= half - 1.0; t += 2.6) beamsAcross(A, cx + la.dx * t, cy + la.dy * t, -la.dy, la.dx, A.floor + A.height - 0.16);
      }
    }
  }

  function dressHall(A) {
    var inside = 1, torchZ = A.floor + Math.min(2.3, A.height - 0.8);
    var spacing = 10;
    A.edges.forEach(function (e, ei) {
      if (e.len < 3.5) return;
      var n = Math.floor(e.len / spacing);
      if (n < 1 && (ei & 1) === 0 && e.len > 5) n = 1;
      for (var k = 0; k < n; k++) {
        var s = spotNear(e, (k + 0.5) * e.len / n, 0.5, 'in', 2, 1.6);
        if (s === null) continue;
        claim(e, s - 0.5, s + 0.5, 'in');
        torch(A, e, s, torchZ, inside);
      }
    });
    corners(A, 0.45, 1, function (p) { bones(p, A.floor, inside); });
    chainsFromCeiling(A, 1, inside);
    for (var k = 0; k < 2; k++) {
      var e = A.edges[(RD() * A.edges.length) | 0];
      if (e.len < 2) continue;
      var bp = onEdge(e, 0.6 + RD() * (e.len - 1.2), 0.4 + RD() * 0.4);
      if (floorFree(A, bp[0], bp[1], 0.6)) bloodDecal(bp[0], bp[1], A.floor, 0.5 + RD() * 0.6, inside);
    }
    slits(A, 6);
    webs(A);
    var path = A.a.path, w = +A.a.width || 3;
    if (path && path.length > 1 && A.height >= 3) {
      for (var i = 0; i < path.length - 1; i++) {
        var a = path[i], b = path[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 2) continue;
        var dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
        for (var t = 1.5; t < len - 1.0; t += 3) {
          var cl = clipLine(A.poly, a[0] + dx * t, a[1] + dy * t, -dy, dx);
          if (cl && cl[1] - cl[0] < w + 1) beamsAcross(A, a[0] + dx * t, a[1] + dy * t, -dy, dx, A.floor + A.height - 0.14);
        }
      }
    }
  }

  function dressCourtyard(A) {
    var h = A.height;
    // warm torches flank every way into shelter: you can see where safety is
    A.edges.forEach(function (e) {
      e.open.forEach(function (o) {
        var other = o.other, warm = (other && (other.roof || other.kind === 'safe' || other.kind === 'hall')) || o.link.covered;
        if (!warm || h < 3) return;
        [-1, 1].forEach(function (sg) {
          var s = o.s + sg * (o.keep + 0.35);
          if (s < 0.6 || s > e.len - 0.6) return;
          var ok = true;
          for (var i = 0; i < e.open.length; i++) { var q = e.open[i]; if (Math.abs(s - q.s) < q.keep + 0.3) ok = false; }
          if (!ok) return;
          claim(e, s - 0.4, s + 0.4, 'in');
          torch(A, e, s, A.floor + Math.min(2.5, h - 0.6), 0);
        });
      });
    });
    if (h >= 4.7) {
      series(A, 14, 0.8, 'in', 4.7, function (e, s) {
        var p = onEdge(e, s), top = A.floor + h - 0.12;
        var hx = p[0] + e.nx * ARM_HOOK[2], hy = p[1] + e.ny * ARM_HOOK[2];
        put('arm', Mface(p[0], p[1], top, e.nx, e.ny), 0);
        hangCage(V(hx, top + ARM_HOOK[1], -hy), RD() * 6.283, 0, 1.2);
      }, { test: function (e, s) { var p = onEdge(e, s, ARM_HOOK[2]); return !blocked(p[0], p[1], A.floor + h - 2.6, A.floor + h + 0.5, 0.6, A); } });
    }
    if (h >= 4) {
      series(A, 8, 0.8, 'in', 4, function (e, s) { banner(A, e, s, A.floor + h - 0.3, Math.min(4, h - 1.6), 0, 0.08); }, {
        test: function (e, s) { var p = onEdge(e, s, 0.3); return !blocked(p[0], p[1], A.floor + h - 0.5, A.floor + h + 0.3, 0.3, A); }
      });
    }
    corners(A, 0.5, 3, function (p) { bones(p, A.floor, 0); });
    for (var k = 0; k < 6; k++) {
      var e = A.edges[(RD() * A.edges.length) | 0];
      if (e.len < 2) continue;
      var bp = onEdge(e, 0.6 + RD() * (e.len - 1.2), 0.4 + RD() * 1.2);
      if (floorFree(A, bp[0], bp[1], 0.6)) bloodDecal(bp[0], bp[1], A.floor, 0.7 + RD() * 1.2);
    }
    if (h >= 2) merlons(A, A.floor + h);
  }

  function dressAlley(A) {
    var inside = 0.55;
    corners(A, 0.45, 2, function (p) { bones(p, A.floor, inside); });
    series(A, 9, 0.5, 'in', 0, function (e, s) { var p = onEdge(e, s, 0.4); bones(p, A.floor, inside); }, {});
    for (var k = 0; k < 3; k++) {
      var e = A.edges[(RD() * A.edges.length) | 0];
      if (e.len < 2) continue;
      var bp = onEdge(e, 0.6 + RD() * (e.len - 1.2), 0.3 + RD() * 0.8);
      if (floorFree(A, bp[0], bp[1], 0.6)) bloodDecal(bp[0], bp[1], A.floor, 0.6 + RD() * 0.8, inside);
    }
    // a body hanging from a beam across the alley, high above the heads
    var path = A.a.path;
    if (path && path.length > 1 && A.height >= 5.0) {
      var bi = 0, bl = 0;
      for (var i = 0; i < path.length - 1; i++) { var l = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]); if (l > bl) { bl = l; bi = i; } }
      if (bl > 4) {
        var a = path[bi], b = path[bi + 1], dx = (b[0] - a[0]) / bl, dy = (b[1] - a[1]) / bl, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        var top = A.floor + A.height - 0.2;
        if (!blocked(mx, my, top - 3, top + 0.4, 0.3, A)) {
          beamsAcross(A, mx, my, -dy, dx, top);
          hangCorpse(V(mx, top - 0.12, -my), RD() * 6, inside);
          bloodDecal(mx + 0.2, my, A.floor, 1.0, inside);
        }
      }
    }
    if (A.height >= 2) A.edges.forEach(function (e) { if (RD() < 0.25 && e.len > 3) { var p = onEdge(e, e.len * RD(), -e.t / 2); put('crow', M(p[0], A.floor + A.height, -p[1], 0, RD() * 6.283, 0, 1.15), 0); } });
  }

  function dressRampart(A) {
    if (A.height >= 0.7 && A.height <= 2.5 && A.under !== 'open') merlons(A, A.floor + A.height);
    if (A.height > 0.5 && !A.a.arcade) hangOutward(A, A.floor + A.height);
    for (var k = 0; k < 2; k++) {
      var e = A.edges[(RD() * A.edges.length) | 0];
      if (e.len < 2) continue;
      var bp = onEdge(e, 0.6 + RD() * (e.len - 1.2), 0.4 + RD() * 0.4);
      if (floorFree(A, bp[0], bp[1], 0.6)) bloodDecal(bp[0], bp[1], A.floor, 0.5 + RD() * 0.6);
    }
  }

  function dressBridge(A) {
    A.edges.forEach(function (e) {
      if (e.len < 3 || A.height < 0.5) return;
      if (RD() < 0.5) { var p = onEdge(e, e.len * (0.2 + RD() * 0.6), -e.t / 2); put('crow', M(p[0], A.floor + A.height, -p[1], 0, RD() * 6.283, 0, 1.15), 0); }
    });
    // a body hangs beneath the boards if there is room below
    var p = [A.cx, A.cy], bottom = A.floor - 0.5, below = 0;
    AN.areas.forEach(function (B) { if (B !== A && inPoly(B.poly, p[0], p[1]) && B.floor < bottom) below = Math.max(below, B.roof ? B.floor + B.height + 0.5 : B.floor); });
    AN.links.forEach(function (L) { var r = linkDist(L, p[0], p[1]); if (r.d < L.hw + 0.5 && r.z < bottom) below = Math.max(below, r.z + (L.covered ? L.height + 0.5 : 0)); });
    if (bottom - 2.75 >= below + 2.4) hangCorpse(V(p[0] + 0.3, bottom, -p[1]), RD() * 6, 0);
  }

  function dressOutside() {
    var R = mulberry(1313), cands = [], i;
    var spawns = (CTX.layout.spawns || []).map(function (s) { return s.pos; });
    var outs = AN.areas.filter(function (A) { return A.kind === 'outside'; });
    [5, 8, 11, 15, 20, 26].forEach(function (d) {
      var x0 = AN.minx - d, x1 = AN.maxx + d, y0 = AN.miny - d, y1 = AN.maxy + d;
      var per = 2 * (x1 - x0 + y1 - y0), step = 3.8;
      for (var s = R() * step; s < per; s += step * (0.7 + R() * 0.6)) {
        var q = s, x, y;
        if (q < x1 - x0) { x = x0 + q; y = y0; } else if ((q -= x1 - x0) < y1 - y0) { x = x1; y = y0 + q; } else if ((q -= y1 - y0) < x1 - x0) { x = x1 - q; y = y1; } else { q -= x1 - x0; x = x0; y = y1 - q; }
        x += (R() - 0.5) * 3; y += (R() - 0.5) * 3;
        cands.push([x, y, d, R()]);
      }
    });
    cands = cands.filter(function (c) {
      if (blocked(c[0], c[1], -0.5, 4.5, 2.2, null)) return false;
      for (var k = 0; k < spawns.length; k++) if (Math.hypot(spawns[k][0] - c[0], spawns[k][1] - c[1]) < 3.5) return false;
      return true;
    });
    cands.forEach(function (c) {
      var near = 60;
      outs.forEach(function (A) { near = Math.min(near, polyEdgeDist(A.poly, c[0], c[1])); });
      c.push(c[2] * 0.6 + near * 0.5 + c[3] * 6);
    });
    cands.sort(function (a, b) { return a[4] - b[4]; });
    var placed = [];
    for (i = 0; i < cands.length && placed.length < 24; i++) {
      var c = cands[i], ok = true;
      for (var k = 0; k < placed.length; k++) if (Math.hypot(placed[k][0] - c[0], placed[k][1] - c[1]) < 3.4) ok = false;
      if (!ok) continue;
      placed.push(c);
      var tilt = (R() - 0.5) * 0.18, yaw = R() * 6.283;
      put(R() < 0.68 ? 'impaled' : 'stakeSkull', M(c[0], 0, -c[1], tilt, yaw, (R() - 0.5) * 0.18, 0.95 + R() * 0.15), 0);
      bloodDecal(c[0] + (R() - 0.5) * 0.4, c[1] + (R() - 0.5) * 0.4, 0.0, 0.8 + R() * 0.8);
    }
    dressRim();
  }

  // The rim of the cliff, out of everyone's reach: boulders in an unbroken line, and dead trees that
  // hold on between them and lean out over the drop.
  var PLATEAU = null;
  function dressRim() {
    var rim = PLATEAU ? window.CastleCliff.rim(PLATEAU.outline) : [], R = mulberry(6606), next = 2, tree = 5;
    rim.forEach(function (p) {
      if (p.s >= next) {
        var big = 0.75 + R() * R() * 1.5, off = 0.7 + big * 0.35 + R() * 0.4;
        put('rock' + (1 + ((R() * 6) | 0)), M(p.x + p.nx * off, -0.1 - big * 0.28, -(p.y + p.ny * off), (R() - 0.5) * 0.3, R() * 6.283, (R() - 0.5) * 0.3, big), 0);
        next = p.s + 1.1 + big * 1.0;
      }
      if (p.s >= tree) {
        var lean = 0.12 + R() * 0.22, o = 1.3 + R() * 0.5;
        put('tree' + (1 + ((R() * 3) | 0)), M(p.x + p.nx * o, -0.25, -(p.y + p.ny * o), -p.ny * lean, R() * 0.6, -p.nx * lean, 1.0 + R() * 0.8), 0);
        tree = p.s + 9 + R() * 14;
      }
    });
  }

  // covered passages and stairwells: a torch every few metres, sides taking turns, the ends kept clear
  function dressLinks() {
    AN.links.forEach(function (L) {
      if (!L.covered) return;
      var A = AN.byId[L.k.from] || AN.byId[L.k.to] || null, side = 1, R = mulberry(hashStr(L.id || 'link'));
      for (var i = 0; i + 1 < L.pts.length; i++) {
        var a = L.pts[i], b = L.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        var keep = L.hw + 1, room = len - 2 * keep;
        if (room < 0.6) continue;
        dx /= len; dy /= len;
        var n = Math.max(1, Math.round(room / 4.2)), gap = room / n;
        for (var k = 0; k < n; k++) {
          var s = keep + gap * (k + 0.5) + (R() - 0.5) * Math.min(0.6, gap * 0.5), t = s / len;
          var lx = -dy * side, ly = dx * side;
          var px = a[0] + dx * s + lx * L.hw, py = a[1] + dy * s + ly * L.hw;
          var z = a[2] + (b[2] - a[2]) * t + Math.min(1.95, L.height - 0.9);
          var m = Mface(px, py, z, -lx, -ly);
          put('torch', m, 1);
          var tip = V(TORCH_TIP[0], TORCH_TIP[1], TORCH_TIP[2]).applyMatrix4(m);
          flame(tip.clone().setY(tip.y - 0.03), 0.1, 0.36, 0.95, [0.32, 0.12, 0.03], 3);
          addFire(tip.clone().setY(tip.y + 0.25), 'torch', A);
          side = -side;
        }
      }
    });
  }

  function dressBats() {
    var A = AN.tower;
    if (!A) return;
    var list = [], R = mulberry(2424);
    for (var i = 0; i < 16; i++) list.push({ r: 5 + R() * 12, h: 5 + R() * 10, sp: (0.25 + R() * 0.35) * (R() < 0.3 ? -1 : 1), ph: R() * 6.283, bob: R() * 6.283, s: 0.9 + R() * 0.6 });
    BATS = { cx: A.cx, cy: A.cy, z: A.floor, list: list };
  }

  // ---------------------------------------------------------------------------------------------
  // Turning the placement lists into meshes
  // ---------------------------------------------------------------------------------------------
  // Everything is cut into blocks, so only the blocks in view are drawn: what is in a room belongs to
  // that room and is drawn only from that room, the next two rooms or close by; the rest goes by
  // where it is. Small things are left out altogether beyond the distance given here.
  var CELL = 40, LEVEL = 20, CHUNKS = [];
  var FAR = { candle: 45, bones1: 55, bones2: 55, rod: 60, blood: 70, coal: 70, chainS: 30, chainL: 40, torch: 90, banner: 110, brazier: 90, altar: 80, cage: 110, corpse: 110, stakeSkull: 130,
    goblets: 35, books: 35, dagger: 30, candleOne: 40, candlestick: 40, candlesTall: 50, candlesRow: 50, ratReal: 40, skullRow: 60, sword: 70, shield: 70, mirror: 70, skeletonLying: 80, skeleton: 80 };
  function cellOf(x, y, z) { return Math.floor(x / CELL) + ',' + Math.floor(z / CELL) + ',' + (y < -0.6 ? 'deep' : Math.floor(y / LEVEL)); }
  function roomOf(x, y, z) { var i = camAreaIdx(x, -z, y); return i >= 0 && AN.areas[i].roof ? i : -1; }
  function addChunk(mesh, name, room) {
    mesh.name = name;
    GROUP.add(mesh);
    var b = mesh.geometry.boundingSphere, far = FAR[name.replace(/^.*-/, '')];
    watch(mesh, b, room, far, 12);
  }
  // near: how close something in a room no one would see from here must be to be drawn all the same
  function watch(mesh, b, room, far, near) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    var top = mesh.isInstancedMesh ? b.center.y : mesh.geometry.boundingBox.max.y;
    CHUNKS.push({ mesh: mesh, x: b.center.x, y: b.center.y, z: b.center.z, r: b.radius, far: (far || 1e4) + b.radius, room: room, near: near, deep: top < -0.6 });
  }
  function inst(name, geo, mat) {
    var list = INST[name];
    return list && list.length ? instances('castle-look-' + name, geo, mat, list) : null;
  }
  // list: {m, inside, v, color}. light: the same with few triangles, drawn beyond `from` metres
  function instances(name, geo, mat, list, light, from) { return crowd(name, [{ geo: geo, light: light, mat: mat }], list, from); }

  // Every kind of prop is one crowd: each frame those that can be seen are picked (pick()), so one
  // draw call per material shows them all, near ones in full detail and far ones with few triangles.
  var CROWDS = [];
  function crowd(name, parts, list, from) {
    var n = list.length, box = new T.Box3(), own = new T.Sphere(), c = new T.Vector3(), col = new T.Color();
    parts.forEach(function (p) { if (!p.geo.boundingBox) p.geo.computeBoundingBox(); box.union(p.geo.boundingBox); });
    box.getBoundingSphere(own);
    list.forEach(function (q) {
      var e = q.m.elements, t = q.color || [1, 1, 1];
      c.copy(own.center).applyMatrix4(q.m);
      q.x = c.x; q.y = c.y; q.z = c.z; q.r = own.radius * q.m.getMaxScaleOnAxis();
      q.room = q.inside === 1 ? roomOf(e[12], e[13] - 0.1, e[14]) : -1;
      q.deep = c.y < -0.6;
      col.setRGB(t[0], t[1], t[2]); q.tint = [col.r, col.g, col.b];
    });
    function level(key) {
      function per(size) { var a = new T.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(T.DynamicDrawUsage); return a; }
      var set = { count: 0, matrix: per(16), inside: per(1), variant: per(1), color: per(3) };   // always: two crowds may share a material, and it can't be drawn both with and without
      set.meshes = parts.map(function (p) {
        var src = p[key], g = new T.BufferGeometry();
        Object.keys(src.attributes).forEach(function (a) { g.setAttribute(a, src.attributes[a]); });
        if (src.index) g.setIndex(src.index);
        g.setAttribute('aLkIn', set.inside); g.setAttribute('aLkVar', set.variant);
        var mesh = new T.InstancedMesh(g, p.mat, 1);
        mesh.instanceMatrix = set.matrix;
        mesh.instanceColor = set.color;
        mesh.frustumCulled = false;
        mesh.name = name;
        GROUP.add(mesh);
        return mesh;
      });
      return set;
    }
    var out = { list: list, far: FAR[name.replace(/^.*-/, '')] || 1e4, near: level('geo'), light: parts[0].light ? level('light') : null,
      from: from || Math.max(9, Math.min(40, own.radius * 10)) };
    out.meshes = out.near.meshes.concat(out.light ? out.light.meshes : []);
    CROWDS.push(out);
    return out;
  }
  // one big mesh, cut up by where its triangles are. g: lists p, n, u and maybe c
  function pieces(name, g, mat, room) {
    var groups = {}, i, k;
    if (room === undefined) room = -1;
    for (i = 0; i < g.p.length; i += 9) {
      k = room >= 0 ? 'all' : cellOf((g.p[i] + g.p[i + 3] + g.p[i + 6]) / 3, (g.p[i + 1] + g.p[i + 4] + g.p[i + 7]) / 3, (g.p[i + 2] + g.p[i + 5] + g.p[i + 8]) / 3);
      (groups[k] = groups[k] || []).push(i / 9);
    }
    Object.keys(groups).forEach(function (key) {
      var t = groups[key], n = t.length, geo = new T.BufferGeometry();
      function take(src, size) {
        var out = new Float32Array(n * 3 * size);
        for (var a = 0; a < n; a++) for (var b = 0; b < 3 * size; b++) out[a * 3 * size + b] = src[t[a] * 3 * size + b];
        return new T.BufferAttribute(out, size);
      }
      geo.setAttribute('position', take(g.p, 3)); geo.setAttribute('normal', take(g.n, 3)); geo.setAttribute('uv', take(g.u, 2));
      if (g.c && g.c.length) geo.setAttribute('color', take(g.c, 3));
      geo.setAttribute('aLkIn', new T.BufferAttribute(new Float32Array(n * 3).fill(room >= 0 ? 1 : 0), 1));
      geo.setAttribute('aLkVar', new T.BufferAttribute(new Float32Array(n * 3), 1));
      geo.computeBoundingSphere();
      addChunk(new T.Mesh(geo, mat), name, room);
    });
  }
  function plainGeo(g) { var gb = new GB(); gb.add(g, new T.Matrix4(), [1, 1, 1]); return gb.geo(); }

  // what our own models are made of; the downloaded ones bring their own pictures
  var MADE_OF = {
    stone: /^(gargoyle|spout|altar|sarcophagus|grave|statue|rubble|column|well)/, wood: /^(coffin|barrel|crate|table|bench|throne|pew|bookshelf|weaponRack|rack|cart)$/
  };
  // too white or too clean for this place as they come
  var TINT = { rock1: [0.24, 0.29, 0.37], rock2: [0.24, 0.29, 0.37], rock3: [0.24, 0.29, 0.37], rock4: [0.24, 0.29, 0.37], rock5: [0.24, 0.29, 0.37], rock6: [0.24, 0.29, 0.37], deadTrunk: [0.3, 0.25, 0.22], deadLog: [0.4, 0.34, 0.3], bed: [0.62, 0.5, 0.46], horse: [0.045, 0.047, 0.052], bust: [0.7, 0.66, 0.6], bookshelfOld: [0.6, 0.5, 0.42], gothicStatue: [0.7, 0.68, 0.66], commode: [0.75, 0.68, 0.62] };
  // how bright our own models should be on the whole; they come much darker than the downloaded ones
  var BRIGHT = { carved: 0.075, timber: 0.06 };
  function lift(geo, want) {
    var c = geo.attributes.color.array, sum = 0;
    for (var i = 0; i < c.length; i += 3) sum += c[i] * 0.3 + c[i + 1] * 0.6 + c[i + 2] * 0.1;
    return Math.max(0.2, Math.min(9, want * c.length / 3 / sum));
  }
  var MODEL_MATS = {};
  function modelMat(name, p) {
    var t = TINT[name] || [1, 1, 1], c = p.color || [1, 1, 1], of = p.own ? MADE_OF.stone.test(name) ? 'carved' : MADE_OF.wood.test(name) ? 'timber' : 'grime' : '';
    var key = p.own ? name : (p.map && p.map.uuid) + t + c;
    if (MODEL_MATS[key]) return MODEL_MATS[key];
    if (p.own) {
      var x = tex(of), up = of === 'grime' ? 1 : lift(p.geo, BRIGHT[of] / x.tone[1]);
      return (MODEL_MATS[key] = of === 'grime' ? propMat({ vertexColors: true, color: [up, up, up], roughness: name === 'candle' ? 0.55 : 0.85, emissive: name === 'candle' ? [0.03, 0.016, 0.006] : null }) :
        scanMat(of, { color: [up, up, up] }));
    }
    var m = MODEL_MATS[key] = propMat({ map: p.map, normalMap: p.normal, color: [t[0] * c[0], t[1] * c[1], t[2] * c[2]], roughness: 1, arm: p.arm });
    return m;
  }

  function buildAll() {
    var propV = propMat({ vertexColors: true, roughness: 0.8 });
    var S = window.CastleShelf;
    if (S) Object.keys(INST).forEach(function (n) {
      if (S.has(n)) crowd('castle-look-' + n, S.parts(n).map(function (p) { return { geo: p.geo, light: p.light, mat: modelMat(n, p) }; }), INST[n]);
    });
    if (window.CastleFurnish) window.CastleFurnish.finish(INST);
    if (INST.rod) {
      var rg = new GB();
      seg(rg, new T.Matrix4(), V(-0.5, 0, 0.07), V(0.5, 0, 0.07), 0.018, 0.018, C_IRON, 5);
      ball(rg, new T.Matrix4(), V(-0.5, 0, 0.07), 0.035, C_IRON);
      ball(rg, new T.Matrix4(), V(0.5, 0, 0.07), 0.035, C_IRON);
      inst('rod', rg.geo(), propV);
    }
    if (INST.banner) {
      var bg = new T.PlaneGeometry(1, 1, 3, 10);
      bg.translate(0, -0.5, 0);
      inst('banner', plainGeo(bg), propMat({ map: ctex('banner'), alphaTest: 0.45, sway: true, variant: true, roughness: 0.95 }));
    }
    if (INST.coal) {
      var cm = basicMat({ color: [1.7, 0.5, 0.1], map: tex('grime').map });
      inst('coal', plainGeo(new T.CircleGeometry(0.33, 14)), cm);
    }
    if (INST.blood) {
      var bm = propMat({ map: ctex('blood'), transparent: true, depthWrite: false, roughness: 0.12, polygonOffset: true, emissive: [0.016, 0.0006, 0.0006] });
      inst('blood', plainGeo(new T.PlaneGeometry(1, 1)), bm).meshes[0].renderOrder = 2;
    }
    if (INST.merlon) {
      var mm = makeSurface({ tex: 'outer', color: [1, 1, 1], feature: null, P: [0, 0, 0, 0], ox: 0.3, oy: 0.7 });
      inst('merlon', new T.BoxGeometry(1, 1, 1), mm);
    }
    if (INST.slitOut) {
      var sg = slitGeo(1, 1);
      inst('slitOut', sg, basicMat({ map: ctex('slit'), color: [1.6, 0.62, 0.2] }));
      SLIT_IN_MAT = basicMat({ map: ctex('slit'), color: [0.03, 0.04, 0.07] });
      inst('slitIn', slitGeo(1, 1), SLIT_IN_MAT);
    }
    if (ROSE_MATS.length) {
      var rg2 = new T.CircleGeometry(1, 48);
      ROSE_MATS.forEach(function (r) {
        var mat = basicMat({ map: ctex('rose'), alphaTest: 0.5, color: r[1] ? [2.4, 1.7, 1.7] : [1.2, 0.75, 0.7], toneMapped: false });
        var mesh = new T.Mesh(rg2, mat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(r[0]);
        mesh.name = 'castle-look-rose-window';
        GROUP.add(mesh);
      });
    }
    if (WEBS.length) {
      var pos = [], uv = [], inA = [];
      WEBS.forEach(function (w) {
        pos.push(w[0].x, w[0].y, w[0].z, w[1].x, w[1].y, w[1].z, w[2].x, w[2].y, w[2].z);
        uv.push(0, 1, 1, 1, 0.5, 0);
        inA.push(1, 1, 1);
      });
      var wg = new T.BufferGeometry();
      wg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      wg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      wg.setAttribute('aLkIn', new T.Float32BufferAttribute(inA, 1));
      wg.computeVertexNormals();
      var wm = new T.Mesh(wg, propMat({ map: ctex('web'), transparent: true, depthWrite: false, roughness: 1, color: [0.42, 0.42, 0.45] }));
      wm.renderOrder = 3;
      wm.name = 'castle-look-cobwebs';
      GROUP.add(wm);
    }
    if (BEAMS.length) {
      var gb = new GB();
      BEAMS.forEach(function (b) {
        var d = new T.Vector3().subVectors(b[1], b[0]), len = d.length();
        if (len < 0.5) return;
        var g = new T.BoxGeometry(len, 0.26, 0.26).toNonIndexed(), p = g.attributes.position, u = g.attributes.uv;
        for (var i = 0; i < u.count; i++) u.setXY(i, (p.getY(i) + p.getZ(i)) / 2, p.getX(i) / 2);   // the grain runs along the beam
        var m = new T.Matrix4().compose(b[0].clone().add(b[1]).multiplyScalar(0.5), new T.Quaternion().setFromEuler(new T.Euler(0, Math.atan2(-d.z, d.x), 0)), V(1, 1, 1));
        gb.add(g, m, [1, 1, 1]);
      });
      var beamGeo = gb.geo(), n = beamGeo.attributes.position.count, ones = new Float32Array(n);
      for (var q = 0; q < n; q++) ones[q] = 1;
      beamGeo.setAttribute('aLkIn', new T.BufferAttribute(ones, 1));
      var bmesh = new T.Mesh(beamGeo, scanMat('timber', { color: [0.75, 0.68, 0.6] }));
      bmesh.name = 'castle-look-beams';
      GROUP.add(bmesh);
    }
    if (BATS) {
      var bl = BATS.list;
      INST.bat = bl.map(function () { return { m: new T.Matrix4(), inside: 0, v: 0 }; });
      inst('bat', geoOf('bat'), propMat({ vertexColors: true, flap: true, roughness: 0.9 }));
    }
    if (window.CastleFurnish && window.CastleFurnish.shades) { var sh = window.CastleFurnish.shades(); if (sh) GROUP.add(sh); }
    if (FX.length) { var fm = buildFlames(FX); fm.name = 'castle-look-flames'; GROUP.add(fm); }
    if (EMB.length) { var em = buildEmbers(EMB); em.name = 'castle-look-embers'; GROUP.add(em); }
    var ash = buildAsh();
    ash.name = 'castle-look-ash';
    GROUP.add(ash);
    // fire list for the light pool
    FIRES.forEach(function (f) { f.light = -1; });
    SCORE = new Float32Array(FIRES.length);
    WANT = new Uint8Array(FIRES.length);
  }

  // the tools and the layout analysis, for gothic.js (the architecture)
  function kit() {
    return {
      T: T, AN: AN, GROUP: GROUP, FX: FX, makeSurface: makeSurface, propMat: propMat, scanMat: scanMat, basicMat: basicMat, tex: tex, ctex: ctex,
      canvas: canvas, canvasTex: canvasTex, GB: GB, V: V, M: M, mul: mul, seg: seg, ball: ball, box: box, Mface: Mface,
      blocked: blocked, openAir: openAir, edgeFree: edgeFree, claim: claim, onEdge: onEdge, linkDist: linkDist, inPoly: inPoly, takenAt: takenAt, take: take,
      mulberry: mulberry, hashStr: hashStr, hh: hh, instances: instances, pieces: pieces, put: put, layout: CTX.layout, EMB: EMB, addFire: addFire, bloodDecal: bloodDecal,
      bones: bones, candles: candles, hangCorpse: hangCorpse, floorFree: floorFree, series: series
    };
  }

  function dress(ctx) {
    if (!T || !AN) return;
    if (ctx) CTX = Object.assign({}, CTX, ctx);
    if (GROUP) return;
    RD = mulberry(4242);
    GROUP = new T.Group();
    GROUP.name = 'castle-look-props';
    try {
      // the architecture first: torches, banners and furniture go where it leaves room
      if (window.CastleGothic) {
        try { window.CastleGothic.build(kit()); } catch (err) {
          if (window.console) console.error('CastleGothic: ' + (err && err.stack || err));
        }
      }
      moveIn(CTX.layout);
      if (window.CastleFurnish) window.CastleFurnish.build(kit());
      AN.areas.forEach(function (A) {
        var r = A.role;
        if (A.kind === 'safe' || A.kind === 'crypt') dressRoom(A);
        else if (r === 'hall') dressHall(A);
        else if (r === 'courtyard') dressCourtyard(A);
        else if (r === 'alley') dressAlley(A);
        else if (r === 'bridge') dressBridge(A);
        else if (r === 'rampart') dressRampart(A);
      });
      AN.areas.forEach(function (A) { if (A.roof && A.kind === 'safe' && A.height > 0) merlons(A, A.floor + A.height + 0.5); });
      dressOutside();
      dressLinks();
      dressBats();
      buildAll();
      CTX.scene.traverse(function (m) {   // the castle's own walls and floors, made by the engine
        if (!m.isMesh || !m.userData.surface || /^(terrain|box)$/.test(m.userData.surface)) return;
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        var A = m.userData.room && AN.byId[m.userData.room];
        watch(m, m.geometry.boundingSphere, A ? A.idx : -1, 0, A ? 40 : 15);
      });
    } catch (err) {
      if (window.console) console.warn('CastleLook: some props were left out (' + (err && err.message) + ')');
    }
    CTX.scene.add(GROUP);
    GROUP.visible = !plainOn;
  }

  // ---------------------------------------------------------------------------------------------
  // update(): every frame, no allocation
  // ---------------------------------------------------------------------------------------------
  var SCORE = null, WANT = null, firstPool = true;
  var _v = null, _p = null, _q = null, _e = null, _m = null, _s = null;

  function pulse(d, s, w) { var x = (d - s) / w; return x < 0 ? 0 : Math.exp(-x * 2.2) * Math.min(1, x * 10); }
  function lightning(t) {
    var P = 13, k = Math.floor(t / P), f = 0, bolt = 0;
    if (hh(k, 91) > 0.18) {
      var start = k * P + 1.5 + hh(k, 92) * (P - 4), d = t - start;
      if (d >= 0 && d < 1.6) {
        f = pulse(d, 0, 0.07) + pulse(d, 0.17, 0.05) * 0.6 + pulse(d, 0.34, 0.18) * 0.95;
        bolt = d < 0.75 ? Math.min(1, f * 1.4) : 0;
      }
      var az = hh(k, 93) * 6.283, el = 0.05 + hh(k, 94) * 0.12;
      U.flashDir.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    }
    U.flash.value = f;
    U.bolt.value = bolt;
    return f;
  }
  function camAreaIdx(x, y, z) {
    var best = -1, bf = -1e9;
    for (var i = 0; i < AN.areas.length; i++) {
      var A = AN.areas[i];
      if (A.floor > bf && z >= A.floor - 0.3 && z <= A.floor + Math.max(A.height, 3) + 1.5 && inPoly(A.poly, x, y)) { best = i; bf = A.floor; }
    }
    return best;
  }
  function pool(dt, t, camera) {
    var n = FIRES.length, i, j, L, f;
    if (!n || !SCORE) { for (j = 0; j < POOL.length; j++) POOL[j].light.intensity = 0; return; }
    var cx = _v.x, cy = _v.y, cz = _v.z, nA = AN.areas.length;
    var ca = camAreaIdx(cx, -cz, cy);
    // rank fires from a point a little ahead of the eye, so the fires in view win over those behind
    var me = camera.matrixWorld.elements, fx = -me[8], fz = -me[10], fl = Math.sqrt(fx * fx + fz * fz);
    if (fl > 1e-4) { cx += fx / fl * 3; cz += fz / fl * 3; }
    for (i = 0; i < n; i++) {
      f = FIRES[i];
      var dx = f.x - cx, dy = f.y - cy, dz = f.z - cz, d2 = dx * dx + dy * dy + dz * dz;
      if (ca >= 0 && f.area >= 0 && f.area !== ca && !AN.adj[ca * nA + f.area]) d2 += 300;
      if (f.light >= 0) d2 -= 4;
      SCORE[i] = d2;
      WANT[i] = 0;
    }
    for (var k = 0; k < POOL.length; k++) {
      var best = -1;
      for (i = 0; i < n; i++) {
        if (WANT[i]) continue;
        var lim = FIRES[i].d + 6;
        if (SCORE[i] > lim * lim) continue;
        if (best < 0 || SCORE[i] < SCORE[best]) best = i;
      }
      if (best < 0) break;
      WANT[best] = 1;
    }
    var rate = firstPool ? 1000 : 2.2;
    for (j = 0; j < POOL.length; j++) {
      L = POOL[j];
      if (L.fire < 0) continue;
      if (WANT[L.fire]) L.w = Math.min(1, L.w + dt * rate);
      else {
        L.w -= dt * rate;
        if (L.w <= 0 || firstPool) { FIRES[L.fire].light = -1; L.fire = -1; L.w = 0; }
      }
    }
    for (i = 0; i < n; i++) {
      if (!WANT[i] || FIRES[i].light >= 0) continue;
      for (j = 0; j < POOL.length; j++) {
        if (POOL[j].fire >= 0) continue;
        L = POOL[j]; f = FIRES[i];
        L.fire = i; L.w = firstPool ? 1 : 0; f.light = j;
        L.light.color.setRGB(f.c[0], f.c[1], f.c[2]);
        L.light.distance = f.d;
        break;
      }
    }
    firstPool = false;
    for (j = 0; j < POOL.length; j++) {
      L = POOL[j];
      if (L.fire < 0 || plainOn) { L.light.intensity = 0; continue; }
      f = FIRES[L.fire];
      var ph = f.ph;
      var flick = 1 + f.fl * (0.1 * Math.sin(t * 9.3 + ph) + 0.07 * Math.sin(t * 23.1 + ph * 1.7) + 0.06 * Math.sin(t * 3.1 + ph * 0.3));
      var w = L.w * L.w * (3 - 2 * L.w);
      L.light.intensity = f.i * flick * w;
      L.light.position.set(f.x + 0.04 * f.fl * Math.sin(t * 7.1 + ph), f.y + 0.03 * f.fl * Math.sin(t * 11.3 + ph), f.z + 0.04 * f.fl * Math.cos(t * 6.3 + ph));
    }
  }
  function swayAll(t) {
    for (var i = 0; i < SWAY.length; i++) {
      var s = SWAY[i];
      _e.set(Math.sin(t * 0.9 + s.ph) * 0.045 * s.amp, s.yaw + Math.sin(t * 0.31 + s.ph) * 0.2, Math.cos(t * 0.73 + s.ph) * 0.035 * s.amp, 'YXZ');
      s.q.m.compose(_p.set(s.x, s.y, s.z), _q.setFromEuler(_e), _s);
    }
  }
  var HOPS = null, here = -1;   // 2: through this door, 1: two doors away
  function hops() {        // which rooms are at most two doors away
    var n = AN.areas.length, i, j, k;
    HOPS = new Uint8Array(n * n);
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      if (i !== j && !AN.adj[i * n + j]) continue;
      HOPS[i * n + j] = 2;
      for (k = 0; k < n; k++) if (AN.adj[j * n + k] && !HOPS[i * n + k]) HOPS[i * n + k] = 1;
    }
  }
  function hideFar(camera) {
    if (!HOPS) hops();
    var now = camAreaIdx(_v.x, -_v.z, _v.y), n = AN.areas.length;
    if (now >= 0 || (here >= 0 && !nearPoly(AN.areas[here].poly, _v.x, -_v.z, 8))) here = now;   // in a doorway you are still in the last room
    var below = _v.y < -2.5, outdoors = here < 0 || !AN.areas[here].roof;
    for (var i = 0; i < CHUNKS.length; i++) {
      var c = CHUNKS[i], dx = c.x - _v.x, dy = c.y - _v.y, dz = c.z - _v.z, d2 = dx * dx + dy * dy + dz * dz, close = c.r + c.near;
      c.mesh.visible = d2 < c.far * c.far && (c.room >= 0 ? (here >= 0 && HOPS[here * n + c.room] >= (outdoors && c.near < 15 ? 2 : 1)) : c.deep === below) || d2 < close * close && d2 < c.far * c.far;
    }
    pick(camera, below, here < 0 ? -1 : here * n, outdoors ? 2 : 1);
  }
  var PLANES = null;
  function pick(camera, below, row, hop) {
    if (!PLANES) PLANES = new T.Frustum();
    PLANES.setFromProjectionMatrix(_m.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix));
    var P = PLANES.planes, vx = _v.x, vy = _v.y, vz = _v.z;
    for (var i = 0; i < CROWDS.length; i++) {
      var c = CROWDS[i], L = c.list, near = c.near, light = c.light;
      near.count = 0; if (light) light.count = 0;
      for (var j = 0; j < L.length; j++) {
        var q = L[j], r = q.r, dx = q.x - vx, dy = q.y - vy, dz = q.z - vz, d2 = dx * dx + dy * dy + dz * dz, lim = c.far + r;
        if (d2 > lim * lim) continue;
        if (!(q.room >= 0 ? row >= 0 && HOPS[row + q.room] >= hop : q.deep === below)) { lim = r + 12; if (d2 > lim * lim) continue; }
        for (var k = 0; k < 6; k++) { var p = P[k], o = p.normal; if (o.x * q.x + o.y * q.y + o.z * q.z + p.constant < -r) break; }
        if (k < 6) continue;
        lim = c.from + r;
        var set = light && d2 > lim * lim ? light : near, at = set.count++, e = q.m.elements, M16 = set.matrix.array;
        for (k = 0, at *= 16; k < 16; k++) M16[at + k] = e[k];
        at /= 16;
        set.inside.array[at] = q.inside || 0; set.variant.array[at] = q.v || 0;
        if (set.color) { set.color.array[at * 3] = q.tint[0]; set.color.array[at * 3 + 1] = q.tint[1]; set.color.array[at * 3 + 2] = q.tint[2]; }
      }
      send(near); if (light) send(light);
    }
  }
  function send(set) {
    for (var i = 0; i < set.meshes.length; i++) { set.meshes[i].count = set.count; set.meshes[i].visible = set.count > 0; }
    if (!set.count) return;
    fresh(set.matrix, set.count * 16); fresh(set.inside, set.count); fresh(set.variant, set.count);
    if (set.color) fresh(set.color, set.count * 3);
  }
  function fresh(a, n) { a.updateRange.offset = 0; a.updateRange.count = n; a.needsUpdate = true; }
  function batsAll(t) {
    if (!BATS || !INST.bat) return;
    var L = BATS.list;
    for (var i = 0; i < L.length; i++) {
      var b = L[i], a = b.ph + t * b.sp, sg = b.sp < 0 ? -1 : 1;
      var x = BATS.cx + Math.cos(a) * b.r, y = BATS.cy + Math.sin(a) * b.r, z = BATS.z + b.h + Math.sin(t * 0.7 + b.bob) * 1.3;
      var vx = -Math.sin(a) * sg, vy = Math.cos(a) * sg;
      _e.set(Math.sin(t * 2.0 + b.bob) * 0.15, Math.atan2(vx, -vy), 0.35 * sg, 'YXZ');
      _q.setFromEuler(_e);
      var q = INST.bat[i];
      q.x = x; q.y = z; q.z = -y;
      q.m.compose(_p.set(x, z, -y), _q, _s.set(b.s, b.s, b.s));
    }
    _s.set(1, 1, 1);
  }

  var dead = false;
  function update(dt, t, camera) {
    if (!T || !CTX || dead) return;
    try {
      if (!_v) { _v = new T.Vector3(); _p = new T.Vector3(); _q = new T.Quaternion(); _e = new T.Euler(); _m = new T.Matrix4(); _s = new T.Vector3(1, 1, 1); }
      dt = dt > 0.25 ? 0.25 : (dt > 0 ? dt : 0);
      U.time.value = t;
      camera.getWorldPosition(_v);
      if (SKY) SKY.position.copy(_v);
      U.cam.value.copy(_v);
      var hpx = CTX.renderer.domElement.height || 720;
      U.px.value = hpx / (2 * Math.tan((camera.fov || 75) * Math.PI / 360));
      var f = plainOn ? 0 : lightning(t);
      if (plainOn) { U.flash.value = 0; U.bolt.value = 0; }
      if (!plainOn) {
        HEMI.intensity = HEMI_I + f * 0.9;
        MOON.intensity = MOON_I;
        if (SAVED.fog) SAVED.fog.color.setRGB(FOG_COL[0] + f * 0.08, FOG_COL[1] + f * 0.09, FOG_COL[2] + f * 0.12);
        if (SLIT_IN_MAT) SLIT_IN_MAT.color.setRGB(0.03 + f * 0.9, 0.04 + f * 0.95, 0.07 + f * 1.2);
      }
      pool(dt, t, camera);
      if (GROUP && GROUP.visible) { swayAll(t); batsAll(t); hideFar(camera); }
    } catch (err) {
      dead = true;
      if (window.console) console.warn('CastleLook: update stopped (' + (err && err.message) + ')');
    }
  }

  // ---------------------------------------------------------------------------------------------
  // setPlain(): the engine shows its flat colours; give it even, neutral light and get out of the way
  // ---------------------------------------------------------------------------------------------
  function setPlain(on) {
    plainOn = !!on;
    if (!T || !CTX || !SAVED) return;
    var r = CTX.renderer, sc = CTX.scene;
    if (plainOn) {
      sc.fog = null;
      sc.background = SAVED.moodBackground;
      r.toneMapping = SAVED.toneMapping; r.toneMappingExposure = SAVED.exposure; r.outputEncoding = SAVED.moodEncoding;
      HEMI.color.setRGB(1, 1, 1); HEMI.groundColor.setRGB(0.62, 0.62, 0.62); HEMI.intensity = 0.9;
      MOON.color.setRGB(1, 1, 1); MOON.intensity = 0.4;
      for (var j = 0; j < POOL.length; j++) POOL[j].light.intensity = 0;
      U.flash.value = 0; U.bolt.value = 0;
    } else {
      sc.fog = SAVED.fog;
      SAVED.fog.color.setRGB(FOG_COL[0], FOG_COL[1], FOG_COL[2]);
      sc.background = SAVED.moodBackground;
      r.toneMapping = SAVED.moodToneMapping; r.toneMappingExposure = SAVED.moodExposure; r.outputEncoding = SAVED.moodEncoding;
      HEMI.color.setRGB(HEMI_SKY[0], HEMI_SKY[1], HEMI_SKY[2]); HEMI.groundColor.setRGB(HEMI_GROUND[0], HEMI_GROUND[1], HEMI_GROUND[2]); HEMI.intensity = HEMI_I;
      MOON.color.setRGB(MOON_COL[0], MOON_COL[1], MOON_COL[2]); MOON.intensity = MOON_I;
      firstPool = true;
    }
    if (GROUP) GROUP.visible = !plainOn;
    CHUNKS.forEach(function (c) { c.mesh.visible = true; });
    // output encoding and tone mapping are compiled into programs: rebuild them
    sc.traverse(function (o) {
      if (!o.material) return;
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < ms.length; i++) ms[i].needsUpdate = true;
    });
    for (var k in MATS) MATS[k].needsUpdate = true;
  }

  window.CastleLook = { init: init, material: material, dress: dress, update: update, setPlain: setPlain,
    parts: function () { return { crowds: CROWDS, chunks: CHUNKS, flames: [].concat.apply([], FX) }; } };       // for tools/game_scene.js, which takes them to the game
})();
