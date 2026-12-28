import { Router } from 'express';
import { jsonBody } from '../middleware/jsonBody.js';
import { loginBody } from '../schemas/auth.schema.js';
import type { AuthService } from '../services/auth.service.js';

export function authRouter(auth: AuthService) {
  const router = Router({ caseSensitive: true, strict: true });

  router.post('/login', jsonBody, async function handleLogin(request, response) {
    const credentials = loginBody.parse(request.body);
    const token = await auth.login(credentials);
    response.set('Cache-Control', 'no-store').json({ token });
  });

  return router;
}
