/* ---------------------------------------------------------------
   Ghost cursor: smoky shader trail with bloom + film grain.
   Vanilla port of the GhostCursor React component for this site
   (uses the global THREE r128 + js/vendor/three-post.js).
   Runs only on mouse/trackpad devices without reduced motion,
   and stops rendering when the trail has faded out.
---------------------------------------------------------------- */
(function () {
  'use strict';
  if (!window.THREE || !THREE.EffectComposer || !THREE.UnrealBloomPass) return;
  if (!matchMedia('(pointer:fine)').matches) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var opts = {
    color: '#B19EEF',
    brightness: 1.0,
    edgeIntensity: 0,
    trailLength: 20,
    inertia: 0.4,
    grainIntensity: 0.05,
    bloomStrength: 0.35,
    bloomRadius: 0.7,
    bloomThreshold: 0,
    fadeDelayMs: 200,
    fadeDurationMs: 1000,
    maxDevicePixelRatio: 0.5,
    targetPixels: 1.3e6
  };

  var host = document.getElementById('ghost');
  if (!host) return;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true, alpha: false, depth: false, stencil: false,
      powerPreference: 'default', premultipliedAlpha: false, preserveDrawingBuffer: false
    });
  } catch (e) { return; }
  renderer.setClearColor(0x000000, 1); // opaque black: invisible under mix-blend-mode:screen
  var cv = renderer.domElement;
  cv.style.cssText = 'display:block;width:100%;height:100%;background:#000;pointer-events:none';
  host.appendChild(cv);

  var MAX = Math.max(1, Math.floor(opts.trailLength));

  var vert = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position,1.0);}';
  var frag = [
    'uniform float iTime;uniform vec3 iResolution;uniform vec2 iMouse;',
    'uniform vec2 iPrevMouse[MAX_TRAIL_LENGTH];uniform float iOpacity;uniform float iScale;',
    'uniform vec3 iBaseColor;uniform float iBrightness;uniform float iEdgeIntensity;',
    'varying vec2 vUv;',
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}',
    'float fbm(vec2 p){float v=0.0,a=0.5;mat2 m=mat2(cos(0.5),sin(0.5),-sin(0.5),cos(0.5));',
    ' for(int i=0;i<5;i++){v+=a*noise(p);p=m*p*2.0;a*=0.5;}return v;}',
    'vec3 tint1(vec3 b){return mix(b,vec3(1.0),0.15);}',
    'vec3 tint2(vec3 b){return mix(b,vec3(0.8,0.9,1.0),0.25);}',
    'vec4 blob(vec2 p,vec2 mp,float intensity,float activity){',
    ' vec2 q=vec2(fbm(p*iScale+iTime*0.1),fbm(p*iScale+vec2(5.2,1.3)+iTime*0.1));',
    ' vec2 r=vec2(fbm(p*iScale+q*1.5+iTime*0.15),fbm(p*iScale+q*1.5+vec2(8.3,2.8)+iTime*0.15));',
    ' float smoke=fbm(p*iScale+r*0.8);',
    ' float radius=0.5+0.3*(1.0/iScale);',
    ' float distFactor=1.0-smoothstep(0.0,radius*activity,length(p-mp));',
    ' float alpha=pow(smoke,2.5)*distFactor;',
    ' vec3 color=mix(tint1(iBaseColor),tint2(iBaseColor),sin(iTime*0.5)*0.5+0.5);',
    ' return vec4(color*alpha*intensity,alpha*intensity);}',
    'void main(){',
    ' vec2 asp=vec2(iResolution.x/iResolution.y,1.0);',
    ' vec2 uv=(gl_FragCoord.xy/iResolution.xy*2.0-1.0)*asp;',
    ' vec2 mouse=(iMouse*2.0-1.0)*asp;',
    ' vec4 acc=blob(uv,mouse,1.0,iOpacity);',
    ' for(int i=0;i<MAX_TRAIL_LENGTH;i++){',
    '  vec2 pm=(iPrevMouse[i]*2.0-1.0)*asp;',
    '  float t=1.0-float(i)/float(MAX_TRAIL_LENGTH);t=t*t;',
    '  if(t>0.01){acc+=blob(uv,pm,t*0.8,iOpacity);}',
    ' }',
    ' vec3 col=1.0-exp(-acc.rgb*iBrightness*0.8);',
    ' vec2 uv01=gl_FragCoord.xy/iResolution.xy;',
    ' float ed=min(min(uv01.x,1.0-uv01.x),min(uv01.y,1.0-uv01.y));',
    ' float edgeMask=mix(1.0-clamp(iEdgeIntensity,0.0,1.0),1.0,clamp(ed*2.0,0.0,1.0));',
    ' gl_FragColor=vec4(col*iOpacity*edgeMask,1.0);',
    '}'
  ].join('\n');

  var trail = [], head = 0;
  for (var i = 0; i < MAX; i++) trail.push(new THREE.Vector2(0.5, 0.5));
  var prev = trail.map(function (v) { return v.clone(); });
  var base = new THREE.Color(opts.color);

  var material = new THREE.ShaderMaterial({
    defines: { MAX_TRAIL_LENGTH: MAX },
    uniforms: {
      iTime: { value: 0 },
      iResolution: { value: new THREE.Vector3(1, 1, 1) },
      iMouse: { value: new THREE.Vector2(0.5, 0.5) },
      iPrevMouse: { value: prev },
      iOpacity: { value: 0 },
      iScale: { value: 1 },
      iBaseColor: { value: new THREE.Vector3(base.r, base.g, base.b) },
      iBrightness: { value: opts.brightness },
      iEdgeIntensity: { value: opts.edgeIntensity }
    },
    vertexShader: vert, fragmentShader: frag,
    transparent: false, depthTest: false, depthWrite: false
  });

  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

  // Half-float buffers stop the faint bloom from banding into square blocks.
  var ext = renderer.extensions;
  THREE.__postType = (renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')))
    ? THREE.HalfFloatType : THREE.UnsignedByteType;
  var composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));
  var bloom = new THREE.UnrealBloomPass(new THREE.Vector2(1, 1), opts.bloomStrength, opts.bloomRadius, opts.bloomThreshold);
  composer.addPass(bloom);

  var passVert = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
  var film = new THREE.ShaderPass({
    uniforms: { tDiffuse: { value: null }, iTime: { value: 0 }, intensity: { value: opts.grainIntensity } },
    vertexShader: passVert,
    fragmentShader: 'uniform sampler2D tDiffuse;uniform float iTime;uniform float intensity;varying vec2 vUv;' +
      'float h1(float n){return fract(sin(n)*43758.5453);}' +
      'void main(){vec4 c=texture2D(tDiffuse,vUv);float n=h1(vUv.x*1000.0+vUv.y*2000.0+iTime)*2.0-1.0;' +
      'c.rgb+=n*intensity*c.rgb;gl_FragColor=c;}'
  });
  composer.addPass(film);
  composer.addPass(new THREE.ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: passVert,
    fragmentShader: 'uniform sampler2D tDiffuse;varying vec2 vUv;' +
      'void main(){gl_FragColor=vec4(clamp(texture2D(tDiffuse,vUv).rgb,0.0,1.0),1.0);}'
  }));

  function resize() {
    var w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    var dpr = Math.min(devicePixelRatio || 1, opts.maxDevicePixelRatio);
    var need = w * h * dpr * dpr;
    var s = need <= opts.targetPixels ? 1 : Math.max(0.5, Math.min(1, Math.sqrt(opts.targetPixels / need)));
    var pr = dpr * s;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    var wpx = Math.max(1, Math.floor(w * pr)), hpx = Math.max(1, Math.floor(h * pr));
    material.uniforms.iResolution.value.set(wpx, hpx, 1);
    material.uniforms.iScale.value = Math.max(0.5, Math.min(2, Math.min(w, h) / 600));
    bloom.setSize(wpx, hpx);
    if (!running) composer.render();
  }

  var target = new THREE.Vector2(0.5, 0.5), vel = new THREE.Vector2();
  var active = false, running = false, opacity = 0, lastMove = performance.now();
  var start = performance.now();

  function frame() {
    var now = performance.now(), t = (now - start) / 1000, mouse = material.uniforms.iMouse.value;
    if (active) {
      vel.set(target.x - mouse.x, target.y - mouse.y);
      mouse.copy(target);
      if (now - lastMove > opts.fadeDelayMs) active = false; // idle: let it drift and fade
      opacity = 1;
    }
    if (!active) {
      vel.multiplyScalar(opts.inertia);
      if (vel.lengthSq() > 1e-6) mouse.add(vel);
      var dt = now - lastMove;
      if (dt > opts.fadeDelayMs) opacity = Math.max(0, 1 - (dt - opts.fadeDelayMs) / opts.fadeDurationMs);
    }
    head = (head + 1) % MAX;
    trail[head].copy(mouse);
    for (var k = 0; k < MAX; k++) prev[k].copy(trail[(head - k + MAX) % MAX]);
    material.uniforms.iOpacity.value = opacity;
    material.uniforms.iTime.value = t;
    film.uniforms.iTime.value = t;
    composer.render();
    if (!active && opacity <= 0.001) { running = false; return; }
    requestAnimationFrame(frame);
  }
  function wake() { if (!running) { running = true; requestAnimationFrame(frame); } }

  addEventListener('pointermove', function (e) {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    var x = Math.min(1, Math.max(0, e.clientX / innerWidth));
    var y = Math.min(1, Math.max(0, 1 - e.clientY / innerHeight));
    if (opacity <= 0.001) { material.uniforms.iMouse.value.set(x, y); for (var k = 0; k < MAX; k++) trail[k].set(x, y); }
    target.set(x, y);
    active = true; lastMove = performance.now();
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', function () { active = false; lastMove = performance.now(); wake(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) active = false; });

  addEventListener('resize', resize);
  resize();
})();
