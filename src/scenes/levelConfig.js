// Data-driven level list. Each entry mirrors one of the original Unity build
// scenes (Assets/vr monument/**/*.unity), which were chained together via
// SceneSwitcher.cs. Instead of reproducing the exact in-scene UI buttons,
// this project uses a hub-and-spoke layout: the jade artifact scene is the
// hub, and each P-area is reachable (and returnable-from) via a portal.
//
// `sky` traces each scene's actual RenderSettings.m_SkyboxMaterial back to
// its source texture (either a Skybox/Panoramic equirect or a Skybox/6-Sided
// cubemap). P4 and P5 use Unity's built-in default skybox (no custom asset),
// so they fall back to a plain blue sky instead (see world/environment.js).
export const LEVELS = [
  {
    id: 'hub',
    title: 'Jade Void Monument',
    glb: '/models/MainArtifact.glb',
    spawn: [0, 0, 3.5],
    color: 0xf5f0e6,
    sky: { type: 'equirect', url: '/sky/hub.jpg' },
    isHub: true,
    // the sun sits behind the monument's top (see world/hubEffects.js)
    backlight: true, // from the light behind the monument (world/hubEffects.js)
  },
  {
    id: 'p1',
    title: 'P1',
    glb: '/models/P1.glb',
    spawn: [0, 0, 3],
    color: 0xff8787,
    // "the whole tone is grey" (the participant): no stars, a grey mist
    sky: { type: 'color', color: 0x464a50 },
    envHdr: '/hdr/Bright_Michigan_Fun_Room.exr',
  },
  {
    id: 'p2',
    title: 'P2',
    glb: '/models/P2.glb',
    spawn: [0, 0, 3],
    color: 0xffa94d,
    // the sky: a golden sea of clouds she chose (Dec 2026), turned so its
    // sun sits where the scene's own sun is
    // (the light on things stays from the old sky, which she confirmed)
    sky: { type: 'equirect', url: '/sky/p2-sea.jpg', envUrl: '/sky/p2.jpg' },
    // The flat directional sun + ambient hemisphere light everything in the
    // scene equally regardless of distance, which read as uniformly bright;
    // this space gets its own point light instead (see p2Effects.js), so
    // the general light here is turned down to let that point light's own
    // falloff actually show as a bright-near-dark-far contrast.
    lightScale: 0.45,
  },
  {
    // Her islands (P3.glb) at night, with the sequence from the
    // participant's own account in the workshop: the visitor's island rises
    // until the phone lights on the water become a starry sky (see
    // world/p3Islands.js). The daytime sky and reflection HDR are replaced
    // by a night colour.
    id: 'p3',
    title: 'P3',
    glb: '/models/P3.glb',
    spawn: [0, 0, 3],
    color: 0x4dabf7,
    sky: { type: 'color', color: 0x0d1426 },
    lightScale: 0.35,
  },
  // The ids p4/p5/p6 are the original Unity scene names; the titles are the
  // participants' numbers (they had been put on the wrong scenes): this room
  // with the game controllers is P5, the white temple is P6, the black box
  // and tunnel (id p6) is P4.
  { id: 'p4', title: 'P5', glb: '/models/P4.glb', spawn: [0, 0, 3], color: 0x69db7c },
  { id: 'p5', title: 'P6', glb: '/models/P5.glb', spawn: [0, 0, 3], color: 0xda77f2 },
  {
    id: 'p6',
    title: 'P4',
    glb: '/models/P6.glb',
    spawn: [0, 0, 3],
    color: 0xffd43b,
    sky: { type: 'equirect', url: '/sky/p6.jpg' },
  },
  {
    id: 'p7',
    title: 'P7',
    glb: '/models/P7.glb',
    spawn: [0, 0, 3],
    color: 0x38d9a9,
    sky: {
      type: 'cube',
      // px/nx swapped: the faces come from a left-handed (Unity) export, and
      // in three's order they met at visible seams all round the sky
      urls: ['/sky/p7/nx.jpg', '/sky/p7/px.jpg', '/sky/p7/py.jpg', '/sky/p7/ny.jpg', '/sky/p7/pz.jpg', '/sky/p7/nz.jpg'],
    },
  },
];
