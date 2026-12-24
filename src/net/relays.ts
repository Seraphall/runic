/**
 * Servers that help two devices reach each other. STUN tells a device its public
 * address. When no direct path exists, which is common between a phone and a
 * computer, a TURN relay passes the messages along.
 */
const STUN: RTCIceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] };

interface Relay {
  name: string;
  server: () => Promise<RTCIceServer>;
}

/** Free and shared, so any one of them may be down. WebRTC tries them all and uses what works. */
const RELAYS: Relay[] = [
  {
    name: 'Open Relay',
    server: async () => ({
      urls: ['turn:staticauth.openrelay.metered.ca:80', 'turns:staticauth.openrelay.metered.ca:443?transport=tcp'],
      // Published by the project for anyone to use.
      ...(await timedLogin('openrelayprojectsecret')),
    }),
  },
  {
    name: 'Open Relay, older login',
    server: async () => ({
      urls: ['turn:openrelay.metered.ca:80', 'turns:openrelay.metered.ca:443?transport=tcp'],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    }),
  },
  {
    // What PeerJS uses unless told otherwise.
    name: 'PeerJS',
    server: async () => ({
      urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
      username: 'peerjs',
      credential: 'peerjsp',
    }),
  },
];

/** The TURN "shared secret" scheme: the username is when it expires, the password signs it. */
export async function timedLogin(secret: string, now = Date.now()) {
  const text = new TextEncoder();
  const username = String(Math.floor(now / 1000) + 24 * 60 * 60);
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, text.encode(username));
  return { username, credential: btoa(String.fromCharCode(...new Uint8Array(signature))) };
}

export const iceServers = async () => [STUN, ...(await Promise.all(RELAYS.map((r) => r.server())))];

/** Which relays this device can use right now. */
export const testRelays = () =>
  Promise.all(RELAYS.map(async ({ name, server }) => ({ name, works: await reaches(await server()) })));

/** Asks for an address on the relay, which only succeeds if it is up and accepts the login. */
function reaches(server: RTCIceServer, within = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    const pc = new RTCPeerConnection({ iceServers: [server], iceTransportPolicy: 'relay' });
    const finish = (works: boolean) => {
      clearTimeout(timer);
      pc.close();
      resolve(works);
    };
    const timer = setTimeout(() => finish(false), within);
    pc.onicecandidate = (e) => {
      if (e.candidate?.candidate) finish(true);
      else if (!e.candidate) finish(false);
    };
    pc.createDataChannel('test');
    pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => finish(false));
  });
}
