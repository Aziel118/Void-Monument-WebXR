// Every asset path in this project is written site-absolute ('/sky/hub.jpg',
// '/models/P2.glb') because that's what the dev server serves. The published
// site lives under a sub-path (aziel118.github.io/Void-Monument-WebXR/), so
// resolve them against Vite's base instead: '/' in dev, './' in the build.
export function assetUrl(path) {
  return import.meta.env.BASE_URL + path.replace(/^\/+/, '');
}
