import twilio from 'twilio';
import dotenv from 'dotenv';

dotenv.config();

let client: twilio.Twilio | null = null;

function getClient(): twilio.Twilio {
  if (!client) {
    if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_SERVICE_SID) {
      throw new Error('Missing Twilio environment variables');
    }
    client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  }
  return client;
}

export const sendOtp = async (phoneNumber: string) => {
  try {
    const serviceSid = process.env.TWILIO_SERVICE_SID as string;
    const verification = await getClient().verify.v2.services(serviceSid).verifications.create({
      to: phoneNumber,
      channel: 'sms'
    });
    return { success: true, status: verification.status };
  } catch (error: any) {
    throw new Error(`OTP Send Error: ${error.message}`);
  }
};

export const verifyOtp = async (phoneNumber: string, code: string) => {
  try {
    const serviceSid = process.env.TWILIO_SERVICE_SID as string;
    const verificationCheck = await getClient().verify.v2.services(serviceSid).verificationChecks.create({
      to: phoneNumber,
      code
    });
    return {
      success: verificationCheck.status === 'approved',
      status: verificationCheck.status
    };
  } catch (error: any) {
    throw new Error(`OTP Verify Error: ${error.message}`);
  }
};
