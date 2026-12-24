import { expect, it } from 'vitest';
import { timedLogin } from './relays';

it('signs a login the way TURN servers check it', async () => {
  // Expected value worked out separately, with Python's hmac.
  expect(await timedLogin('openrelayprojectsecret', 1_700_000_000_000)).toEqual({
    username: '1700086400',
    credential: 'g6STpvU1+ONnkMC+yOtKRbXovvI=',
  });
});
