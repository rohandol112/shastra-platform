import { OAuth2Client } from 'google-auth-library';
import dotenv from 'dotenv';

dotenv.config();

let client: OAuth2Client | null = null;

function getClient(): OAuth2Client {
  if (!client) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
      throw new Error('Missing Google Auth environment variables');
    }
    client = new OAuth2Client(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      process.env.GOOGLE_REDIRECT_URI
    );
  }
  return client;
}

export const getGoogleAuthUrl = () => {
  return getClient().generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/userinfo.profile', 'https://www.googleapis.com/auth/userinfo.email']
  });
};

export const getGoogleUserInfo = async (code: string) => {
  try {
    const oauthClient = getClient();
    const { tokens } = await oauthClient.getToken(code);
    oauthClient.setCredentials(tokens);
    const ticket = await oauthClient.verifyIdToken({
      idToken: tokens.id_token as string,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    if (!payload) throw new Error('No payload in ticket');
    return {
      email: payload.email,
      firstName: payload.given_name || '',
      lastName: payload.family_name || '',
      avatar: payload.picture || null,
      googleId: payload.sub
    };
  } catch (error: any) {
    console.error('Google token verification failed:', error.message);
    throw new Error('Google token verification failed');
  }
};

export const verifyGoogleToken = async (token: string) => {
  try {
    const ticket = await getClient().verifyIdToken({
      idToken: token,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    if (!payload) throw new Error('No payload in ticket');
    return {
      email: payload.email,
      firstName: payload.given_name || '',
      lastName: payload.family_name || '',
      avatar: payload.picture || null,
      googleId: payload.sub
    };
  } catch (error: any) {
    console.error('Google token verification failed:', error.message);
    throw new Error('Google token verification failed');
  }
};
