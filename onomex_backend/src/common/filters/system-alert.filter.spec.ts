import { ConflictException } from '@nestjs/common';
import { AllExceptionsFilter } from './system-alert.filter';

describe('AllExceptionsFilter', () => {
  const run = async (exception: unknown, body: any = {}) => {
    const createAlert = jest.fn();
    const json = jest.fn();
    const host: any = {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/x', method: 'POST', body }),
        getResponse: () => ({ status: () => ({ json }) }),
      }),
    };
    await new AllExceptionsFilter({ createAlert } as any).catch(
      exception,
      host,
    );
    return {
      response: json.mock.calls[0][0],
      alert: createAlert.mock.calls[0]?.[0],
    };
  };

  it('keeps the details of a version conflict', async () => {
    const { response } = await run(
      new ConflictException({
        error: 'STALE_VERSION',
        message: 'Changed elsewhere',
        currentVersion: 4,
      }),
    );
    expect(response).toMatchObject({
      statusCode: 409,
      error: 'STALE_VERSION',
      message: 'Changed elsewhere',
      currentVersion: 4,
    });
  });

  it('never stores passwords, tokens or keys in alerts', async () => {
    const { alert, response } = await run(new Error('boom'), {
      user: 'asha',
      newPassword: 'hunter2',
      config: { stripeSecretKey: 'sk_1', list: [{ access_token: 'tok_1' }] },
    });
    const stored = JSON.stringify(alert.details.body);
    expect(stored).toContain('asha');
    expect(stored).not.toMatch(/hunter2|sk_1|tok_1/);
    expect(response.message).toBe('Internal server error');
  });
});
