// No application credentials, wallet settings or process injection flags.
// Both npm and the compiler need normal user directories for their caches.
const runtime = ['PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME'];
export function childEnv(env = process.env) {
  return Object.fromEntries(runtime.filter(name=>env[name]).map(name=>[name,env[name]]));
}
