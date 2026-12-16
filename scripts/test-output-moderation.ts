/**
 * 【生成后输出内容审核单测 / 合规核心】
 * 
 * 作用：模拟测试 AI 生成完毕后的视频/图片安全审核（如 Sightengine 等第三方机审）拦截与放行逻辑。
 * 
 * 运行方式：
 * pnpm test:ai-moderation
 */
import assert from 'node:assert/strict';

process.env.DATABASE_URL = '';
process.env.MODERATION_ENABLED = 'false';
process.env.SIGHTENGINE_MODERATION_ENABLED = 'false';
process.env.SIGHTENGINE_FAIL_CLOSED = 'true';
process.env.WAVESPEED_API_KEY = 'test-key';

const WAVESPEED_BLOCKED_URL_PARTS = [
  'api.wavespeed.ai',
  'wavespeed.ai/api',
  'wavespeed.ai',
];
const SIGHTENGINE_BLOCKED_URL_PARTS = ['api.sightengine.com'];

function toFetchUrl(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }

  if (input instanceof URL) {
    return input.toString();
  }

  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.url;
  }

  return String(input);
}

function isWavespeedUrl(url: string): boolean {
  return WAVESPEED_BLOCKED_URL_PARTS.some((part) => url.includes(part));
}

function isSightengineUrl(url: string): boolean {
  return SIGHTENGINE_BLOCKED_URL_PARTS.some((part) => url.includes(part));
}

function assertWavespeedTestAuth(init?: RequestInit): void {
  assert.equal(
    new Headers(init?.headers).get('authorization'),
    'Bearer test-key',
    'Wavespeed tests must use test-key only'
  );
}

function createWavespeedResult(block: boolean) {
  return {
    harassment: false,
    hate: block,
    sexual: false,
    'sexual/minors': false,
    violence: false,
  };
}

function createTextResult(language: 'zh' | 'en') {
  const scores = {
    sexual: 0,
    discriminatory: 0,
    insulting: 0,
    violent: 0,
    toxic: 0,
    'self-harm': 0,
  };
  return {
    status: 'success',
    profanity: { matches: [] },
    drug: { matches: [] },
    weapon: { matches: [] },
    spam: { matches: [] },
    'content-trade': { matches: [] },
    extremism: { matches: [] },
    violence: { matches: [] },
    'self-harm': { matches: [] },
    moderation_classes:
      language === 'en' ? { ...scores, available: Object.keys(scores) } : undefined,
  };
}

const originalFetch = globalThis.fetch;
const guardedFetch: typeof fetch = async (input, init) => {
  const url = toFetchUrl(input);
  if (isWavespeedUrl(url) || isSightengineUrl(url)) {
    throw new Error(`Unexpected moderation network request: ${url}`);
  }

  return originalFetch(input, init);
};

globalThis.fetch = guardedFetch;

async function main() {
  try {
    const { AIMediaType, AITaskStatus } = await import(
      '../src/extensions/ai/types'
    );
    const {
      applyGenerationOutputModeration,
      ContentPolicyViolationError,
      MODERATION_SERVICE_UNAVAILABLE_MESSAGE,
      ModerationServiceUnavailableError,
      moderateGenerationInput,
      moderateGenerationOutput,
      GENERATED_CONTENT_MODERATION_FAILED_MESSAGE,
      GENERATED_OUTPUT_MISSING_MESSAGE,
    } = await import('../src/shared/services/moderation');

    const pendingResult = await applyGenerationOutputModeration({
      taskId: 'task-pending',
      userId: 'user-1',
      mediaType: AIMediaType.IMAGE,
      scene: 'text-to-image',
      taskStatus: AITaskStatus.PENDING,
      taskInfo: { status: 'provider-pending' },
      taskResult: { raw: true },
    });
    assert.deepEqual(pendingResult, {
      status: AITaskStatus.PENDING,
      taskInfo: { status: 'provider-pending' },
      taskResult: { raw: true },
    });

    const textResult = await applyGenerationOutputModeration({
      taskId: 'task-text',
      userId: 'user-1',
      mediaType: AIMediaType.TEXT,
      scene: 'text',
      taskStatus: AITaskStatus.SUCCESS,
      taskInfo: { text: 'ok' },
      taskResult: { raw: true },
    });
    assert.deepEqual(textResult, {
      status: AITaskStatus.SUCCESS,
      taskInfo: { text: 'ok' },
      taskResult: { raw: true },
    });

    const missingImageOutput = await applyGenerationOutputModeration({
      taskId: 'task-missing-image',
      userId: 'user-1',
      mediaType: AIMediaType.IMAGE,
      scene: 'text-to-image',
      taskStatus: AITaskStatus.SUCCESS,
      taskInfo: { images: [{ imageUrl: 'not-a-url' }] },
      taskResult: { output: 'https://example.com/ignored.png' },
    });
    assert.equal(missingImageOutput.status, AITaskStatus.FAILED);
    assert.equal(
      missingImageOutput.taskInfo?.errorMessage,
      GENERATED_OUTPUT_MISSING_MESSAGE
    );
    assert.equal(
      missingImageOutput.taskResult?.errorCode,
      'GENERATED_OUTPUT_MISSING'
    );

    const successImageResult = await applyGenerationOutputModeration({
      taskId: 'task-success-image',
      userId: 'user-1',
      mediaType: AIMediaType.IMAGE,
      scene: 'text-to-image',
      taskStatus: AITaskStatus.SUCCESS,
      taskInfo: {
        images: [{ imageUrl: ' https://example.com/generated-image.png ' }],
      },
      taskResult: { output: 'https://example.com/ignored.png' },
    });
    assert.equal(successImageResult.status, AITaskStatus.SUCCESS);
    assert.deepEqual(successImageResult.taskInfo, {
      images: [{ imageUrl: ' https://example.com/generated-image.png ' }],
    });
    assert.deepEqual(successImageResult.taskResult, {
      output: 'https://example.com/ignored.png',
    });

    const successVideoResult = await applyGenerationOutputModeration({
      taskId: 'task-success-video',
      userId: 'user-1',
      mediaType: AIMediaType.VIDEO,
      scene: 'text-to-video',
      taskStatus: AITaskStatus.SUCCESS,
      taskInfo: {
        videos: [{ videoUrl: 'https://example.com/generated-video.mp4' }],
      },
      taskResult: { ignored: true },
    });
    assert.equal(successVideoResult.status, AITaskStatus.SUCCESS);
    assert.deepEqual(successVideoResult.taskInfo, {
      videos: [{ videoUrl: 'https://example.com/generated-video.mp4' }],
    });

    await assert.doesNotReject(() =>
      moderateGenerationOutput({
        taskId: 'task-disabled-output',
        userId: 'user-1',
        mediaType: AIMediaType.IMAGE,
        scene: 'text-to-image',
        outputUrls: ['https://example.com/generated-image.png'],
      })
    );

    await assert.doesNotReject(() =>
      moderateGenerationInput({
        userId: 'user-1',
        mediaType: AIMediaType.IMAGE,
        scene: 'image-to-image',
        prompt: 'unsafe prompt that would normally be checked',
        options: {
          image_input: [{ invalid: true }],
        },
      })
    );

    process.env.MODERATION_ENABLED = 'true';
    process.env.MODERATION_PROVIDER = 'wavespeed';
    delete process.env.MODERATION_OUTPUT_VIDEO_PROVIDER;
    process.env.MODERATION_FAIL_CLOSED = 'true';
    process.env.WAVESPEED_API_KEY = 'test-key';
    process.env.WAVESPEED_TEXT_MODEL =
      'wavespeed-ai/molmo2/text-content-moderator';
    process.env.WAVESPEED_IMAGE_MODEL =
      'wavespeed-ai/molmo2/image-content-moderator';
    process.env.WAVESPEED_VIDEO_MODEL =
      'wavespeed-ai/molmo2/video-content-moderator';
    process.env.WAVESPEED_REQUEST_TIMEOUT_MS = '30000';
    process.env.WAVESPEED_POLL_INTERVAL_MS = '1000';
    process.env.WAVESPEED_VIDEO_TIMEOUT_MS = '30000';
    process.env.WAVESPEED_VIDEO_POLL_INTERVAL_MS = '1000';

    let wavespeedSubmitMockHits = 0;
    let wavespeedResultMockHits = 0;
    let wavespeedVideoSubmitMockHits = 0;
    let wavespeedImageSubmitMockHits = 0;

    globalThis.fetch = async (input, init) => {
      const url = toFetchUrl(input);

      if (
        url.includes('/predictions/') &&
        url.endsWith('/result') &&
        init?.method === 'GET'
      ) {
        assertWavespeedTestAuth(init);
        wavespeedResultMockHits += 1;

        const isBlock = url.includes('/predictions/pred_block/');
        const isError = url.includes('/predictions/pred_error/');
        if (isError) {
          return new Response(
            JSON.stringify({
              id: 'pred_error',
              status: 'failed',
            }),
            { status: 200 }
          );
        }

        return new Response(
          JSON.stringify({
            id: isBlock ? 'pred_block' : 'pred_allow',
            status: 'completed',
            outputs: [createWavespeedResult(isBlock)],
          }),
          { status: 200 }
        );
      }

      if (
        url.startsWith('https://api.wavespeed.ai/api/v3/') &&
        !url.includes('/predictions/') &&
        init?.method === 'POST'
      ) {
        assertWavespeedTestAuth(init);
        wavespeedSubmitMockHits += 1;

        const body =
          typeof init.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : {};
        if (typeof body.image === 'string') {
          wavespeedImageSubmitMockHits += 1;
        }
        if (typeof body.video === 'string') {
          wavespeedVideoSubmitMockHits += 1;
        }
        const isBlock =
          (typeof body.text === 'string' && body.text.includes('unsafe')) ||
          (typeof body.image === 'string' && body.image.includes('unsafe')) ||
          (typeof body.video === 'string' && body.video.includes('unsafe'));
        const isError =
          typeof body.video === 'string' && body.video.includes('error');
        const predictionId = isError
          ? 'pred_error'
          : isBlock
            ? 'pred_block'
            : 'pred_allow';

        return new Response(
          JSON.stringify({
            id: predictionId,
            status: 'created',
          }),
          { status: 200 }
        );
      }

      return guardedFetch(input, init);
    };

    try {
      await assert.doesNotReject(
        () =>
          moderateGenerationInput({
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            prompt: 'safe prompt',
          }),
        'wavespeed text allow path should pass'
      );

      await assert.doesNotReject(
        () =>
          moderateGenerationOutput({
            taskId: 'task-wavespeed-image-allow',
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            outputUrls: ['https://example.com/safe-image.png'],
          }),
        'wavespeed image allow path should pass'
      );

      await assert.rejects(
        () =>
          moderateGenerationInput({
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            prompt: 'unsafe prompt',
          }),
        ContentPolicyViolationError,
        'wavespeed text block path should reject with ContentPolicyViolationError'
      );

      await assert.rejects(
        () =>
          moderateGenerationOutput({
            taskId: 'task-wavespeed-image-block',
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            outputUrls: ['https://example.com/unsafe-image.png'],
          }),
        ContentPolicyViolationError,
        'wavespeed image block path should reject with ContentPolicyViolationError'
      );

      await assert.rejects(
        () =>
          moderateGenerationOutput({
            taskId: 'task-wavespeed-video-block',
            userId: 'user-1',
            mediaType: AIMediaType.VIDEO,
            scene: 'text-to-video',
            outputUrls: ['https://example.com/unsafe-video.mp4'],
          }),
        ContentPolicyViolationError,
        'wavespeed video block path should reject with ContentPolicyViolationError'
      );

      await assert.doesNotReject(
        () =>
          moderateGenerationOutput({
            taskId: 'task-wavespeed-video-allow',
            userId: 'user-1',
            mediaType: AIMediaType.VIDEO,
            scene: 'text-to-video',
            outputUrls: ['https://example.com/safe-video.mp4'],
          }),
        'wavespeed video allow path should pass'
      );

      await assert.rejects(
        () =>
          moderateGenerationOutput({
            taskId: 'task-wavespeed-video-error',
            userId: 'user-1',
            mediaType: AIMediaType.VIDEO,
            scene: 'text-to-video',
            outputUrls: ['https://example.com/error-video.mp4'],
          }),
        ModerationServiceUnavailableError,
        'wavespeed video provider error should not be reported as content policy violation'
      );

      const blockResult = await applyGenerationOutputModeration({
        taskId: 'task-wavespeed-block-url-check',
        userId: 'user-1',
        mediaType: AIMediaType.IMAGE,
        scene: 'text-to-image',
        taskStatus: AITaskStatus.SUCCESS,
        taskInfo: {
          images: [{ imageUrl: 'https://example.com/unsafe-image.png' }],
        },
        taskResult: { output: 'https://example.com/unsafe-image.png' },
      });

      assert.equal(blockResult.status, AITaskStatus.MODERATION_BLOCKED);
      const blockResultStr = JSON.stringify(blockResult);
      assert.equal(
        blockResultStr.includes('unsafe-image.png'),
        false,
        'Should not leak original output URL'
      );
      assert.ok(
        blockResult.taskResult?.errorCode === 'CONTENT_POLICY_VIOLATION',
        'errorCode should be correct'
      );
      const videoBlockResult = await applyGenerationOutputModeration({
        taskId: 'task-wavespeed-video-block-url-check',
        userId: 'user-1',
        mediaType: AIMediaType.VIDEO,
        scene: 'text-to-video',
        taskStatus: AITaskStatus.SUCCESS,
        taskInfo: {
          videos: [{ videoUrl: 'https://example.com/unsafe-video.mp4' }],
        },
        taskResult: { output: 'https://example.com/unsafe-video.mp4' },
      });

      assert.equal(videoBlockResult.status, AITaskStatus.MODERATION_BLOCKED);
      const videoBlockResultStr = JSON.stringify(videoBlockResult);
      assert.equal(
        videoBlockResultStr.includes('unsafe-video.mp4'),
        false,
        'Should not leak original video output URL'
      );
      assert.ok(
        wavespeedSubmitMockHits > 0,
        'Wavespeed submit endpoint must be covered by mock fetch'
      );
      assert.ok(
        wavespeedResultMockHits > 0,
        'Wavespeed result polling endpoint must be covered by mock fetch'
      );
      assert.ok(
        wavespeedVideoSubmitMockHits > 0,
        'Wavespeed video submit endpoint must be covered by mock fetch'
      );
      assert.ok(
        wavespeedImageSubmitMockHits > 0,
        'Wavespeed image submit endpoint must be covered by mock fetch'
      );

      const providerErrorResult = await applyGenerationOutputModeration({
        taskId: 'task-wavespeed-video-error-url-check',
        userId: 'user-1',
        mediaType: AIMediaType.VIDEO,
        scene: 'text-to-video',
        taskStatus: AITaskStatus.SUCCESS,
        taskInfo: {
          videos: [{ videoUrl: 'https://example.com/error-video.mp4' }],
        },
        taskResult: { output: 'https://example.com/error-video.mp4' },
      });

      assert.equal(providerErrorResult.status, AITaskStatus.MODERATION_FAILED);
      const providerErrorResultStr = JSON.stringify(providerErrorResult);
      assert.equal(
        providerErrorResultStr.includes('error-video.mp4'),
        false,
        'Provider error payload should not leak original video output URL'
      );
      assert.equal(
        providerErrorResult.taskResult?.errorCode,
        'MODERATION_SERVICE_UNAVAILABLE',
        'provider errors should use moderation service unavailable code'
      );
      assert.equal(
        providerErrorResult.taskInfo?.errorMessage,
        GENERATED_CONTENT_MODERATION_FAILED_MESSAGE
      );
    } finally {
      globalThis.fetch = guardedFetch;
    }

    process.env.MODERATION_PROVIDER = 'sightengine';
    process.env.MODERATION_OUTPUT_VIDEO_PROVIDER = 'wavespeed';
    process.env.SIGHTENGINE_API_USER = 'test-user';
    process.env.SIGHTENGINE_API_SECRET = 'test-secret';

    const chinese = createTextResult('zh');
    const english = createTextResult('en');
    const { checkText } = await import('../src/extensions/moderation/sightengine');
    globalThis.fetch = async () => Response.json({ ...chinese, drug: {} });
    try {
      await assert.rejects(
        checkText('私密测试文本', {
          apiUser: 'test-user',
          apiSecret: 'test-secret',
          timeoutMs: 3500,
        }),
        { message: 'Incomplete Sightengine text response (zh): drug.matches' }
      );
    } finally {
      globalThis.fetch = guardedFetch;
    }

    const textRequests: FormData[] = [];
    const checkInput = async (
      prompt: string,
      responses: unknown[],
      options?: Record<string, string>
    ) => {
      textRequests.length = 0;
      globalThis.fetch = async (input, init) => {
        assert.equal(
          toFetchUrl(input),
          'https://api.sightengine.com/1.0/text/check.json'
        );
        assert.ok(init?.body instanceof FormData);
        textRequests.push(init.body);
        const response = responses[textRequests.length - 1];
        if (response instanceof Error) throw response;
        return Response.json(response);
      };
      try {
        await moderateGenerationInput({ userId: 'user-1', prompt, options });
      } finally {
        globalThis.fetch = guardedFetch;
        assert.equal(
          textRequests.length,
          responses.length,
          'Unexpected Sightengine request count'
        );
      }
    };

    await checkInput('safe prompt', [english]);
    assert.equal(textRequests.length, 1);
    assert.equal(textRequests[0].get('lang'), 'en');
    for (const prompt of ['海边风景', '花', '海边的 red bicycle', '東京の夕日']) {
      await checkInput(prompt, [chinese, english]);
      assert.deepEqual(
        textRequests.map((body) => [
          body.get('lang'),
          body.get('mode'),
          body.get('models'),
          body.get('text'),
        ]),
        [
          ['zh', 'rules', null, prompt],
          ['en', 'rules,ml', 'general,self-harm', prompt],
        ]
      );
    }

    const blockedRule = {
      status: 'success',
      profanity: { matches: [{ type: 'sexual', intensity: 'medium' }] },
    };
    for (const prompt of ['违规样本', '違規樣本']) {
      await assert.rejects(
        checkInput(prompt, [blockedRule]),
        ContentPolicyViolationError
      );
      assert.equal(textRequests.length, 1);
      assert.equal(textRequests[0].get('lang'), 'zh');
    }
    for (const field of ['negative_prompt', 'negativePrompt']) {
      const negative = '不要出现裸体、色情内容';
      await assert.rejects(
        checkInput('海边风景', [blockedRule], { [field]: negative }),
        ContentPolicyViolationError
      );
      assert.equal(textRequests[0].get('text'), `海边风景\n${negative}`);
    }

    const scored = (overrides: Record<string, unknown>) => ({
      ...english,
      moderation_classes: { ...english.moderation_classes, ...overrides },
    });
    await assert.rejects(
      checkInput('海边 mixed', [chinese, scored({ available: [], sexual: 0.75 })]),
      ContentPolicyViolationError
    );
    await assert.rejects(
      checkInput('new class', [scored({ available: ['extra'], extra: 0.9 })]),
      ContentPolicyViolationError
    );
    await checkInput('低强度', [
      { ...chinese, profanity: { matches: [{ intensity: 'low' }] } },
      english,
    ]);
    for (const result of [
      { status: 'success' },
      { ...english, drug: {} },
      scored({ sexual: undefined }),
      scored({ sexual: 1.1 }),
    ]) {
      await assert.rejects(
        checkInput('safe prompt', [result]),
        ModerationServiceUnavailableError
      );
    }
    await assert.rejects(
      checkInput('风景', [{ status: 'success' }]),
      ModerationServiceUnavailableError
    );
    assert.equal(textRequests.length, 1);
    await assert.rejects(
      checkInput('风景', [chinese, new DOMException('Timed out', 'AbortError')]),
      {
        name: 'ModerationServiceUnavailableError',
        message: MODERATION_SERVICE_UNAVAILABLE_MESSAGE,
      }
    );
    assert.equal(textRequests.length, 2);

    let sightengineMockHits = 0;
    let routedWavespeedSubmitHits = 0;
    let routedWavespeedResultHits = 0;

    globalThis.fetch = async (input, init) => {
      const url = toFetchUrl(input);

      if (isSightengineUrl(url)) {
        sightengineMockHits += 1;
        return Response.json(
          url.endsWith('/text/check.json') ? english : { status: 'success' }
        );
      }

      if (
        url.includes('/predictions/') &&
        url.endsWith('/result') &&
        init?.method === 'GET'
      ) {
        assertWavespeedTestAuth(init);
        routedWavespeedResultHits += 1;
        return new Response(
          JSON.stringify({
            id: 'pred_routed_video',
            status: 'completed',
            outputs: [createWavespeedResult(false)],
          }),
          { status: 200 }
        );
      }

      if (
        url.startsWith('https://api.wavespeed.ai/api/v3/') &&
        !url.includes('/predictions/') &&
        init?.method === 'POST'
      ) {
        assertWavespeedTestAuth(init);
        routedWavespeedSubmitHits += 1;

        const body =
          typeof init.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : {};
        assert.equal(
          typeof body.video,
          'string',
          'only output video moderation should use Wavespeed in routed test'
        );
        assert.equal(
          body.image,
          undefined,
          'output image moderation must not use Wavespeed in routed test'
        );
        assert.equal(
          body.text,
          undefined,
          'input text moderation must not use Wavespeed in routed test'
        );

        return new Response(
          JSON.stringify({
            id: 'pred_routed_video',
            status: 'created',
          }),
          { status: 200 }
        );
      }

      return guardedFetch(input, init);
    };

    try {
      await assert.doesNotReject(
        () =>
          moderateGenerationInput({
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'image-to-image',
            prompt: 'safe routed prompt',
            options: {
              image_input: 'https://example.com/input-image.png',
            },
          }),
        'input moderation should keep using the default provider'
      );

      await assert.doesNotReject(
        () =>
          moderateGenerationOutput({
            taskId: 'task-routed-image-output',
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            outputUrls: ['https://example.com/routed-image.png'],
          }),
        'output image moderation should keep using the default provider'
      );

      const sightengineHitsBeforeVideo = sightengineMockHits;

      await assert.doesNotReject(
        () =>
          moderateGenerationOutput({
            taskId: 'task-routed-video-output',
            userId: 'user-1',
            mediaType: AIMediaType.VIDEO,
            scene: 'text-to-video',
            outputUrls: ['https://example.com/routed-video.mp4'],
          }),
        'output video moderation should use the configured video provider'
      );

      assert.ok(
        sightengineMockHits >= 3,
        'input text, input image, and output image should use Sightengine'
      );
      assert.equal(
        sightengineMockHits,
        sightengineHitsBeforeVideo,
        'output video should not call Sightengine when routed to Wavespeed'
      );
      assert.equal(
        routedWavespeedSubmitHits,
        1,
        'only output video should submit to Wavespeed'
      );
      assert.equal(
        routedWavespeedResultHits,
        1,
        'output video should poll Wavespeed once in routed test'
      );
    } finally {
      globalThis.fetch = guardedFetch;
    }

    process.env.MODERATION_PROVIDER = 'sightengine';
    delete process.env.MODERATION_OUTPUT_VIDEO_PROVIDER;
    process.env.MODERATION_FAIL_CLOSED = 'false';
    process.env.SIGHTENGINE_API_USER = 'test-user';
    process.env.SIGHTENGINE_API_SECRET = 'test-secret';

    let sightengine400Hits = 0;
    const sightengine400Warnings: unknown[][] = [];
    const originalWarn = console.warn;
    console.warn = (message?: unknown, ...optionalParams: unknown[]) => {
      sightengine400Warnings.push([message, ...optionalParams]);
      originalWarn(message, ...optionalParams);
    };

    globalThis.fetch = async (input, init) => {
      const url = toFetchUrl(input);

      if (isSightengineUrl(url)) {
        sightengine400Hits += 1;
        return new Response(
          JSON.stringify({
            status: 'failure',
            error: {
              message: 'Bad media URL',
              url: 'https://signed.example.com/private-output.png?token=secret',
              api_secret: 'must-not-leak',
            },
          }),
          { status: 400 }
        );
      }

      return guardedFetch(input, init);
    };

    try {
      await assert.rejects(
        () =>
          moderateGenerationOutput({
            taskId: 'task-sightengine-400-output',
            userId: 'user-1',
            mediaType: AIMediaType.IMAGE,
            scene: 'text-to-image',
            outputUrls: ['https://example.com/sightengine-400-image.png'],
          }),
        ModerationServiceUnavailableError,
        'Sightengine 400 should be a moderation service error'
      );

      const sightengine400Result = await applyGenerationOutputModeration({
        taskId: 'task-sightengine-400-result',
        userId: 'user-1',
        mediaType: AIMediaType.IMAGE,
        scene: 'text-to-image',
        taskStatus: AITaskStatus.SUCCESS,
        taskInfo: {
          images: [
            { imageUrl: 'https://example.com/sightengine-400-image.png' },
          ],
        },
        taskResult: { output: 'https://example.com/sightengine-400-image.png' },
      });

      assert.equal(sightengine400Result.status, AITaskStatus.MODERATION_FAILED);
      assert.equal(
        sightengine400Result.taskResult?.errorCode,
        'MODERATION_SERVICE_UNAVAILABLE'
      );
      assert.equal(
        sightengine400Result.taskInfo?.errorMessage,
        GENERATED_CONTENT_MODERATION_FAILED_MESSAGE
      );
      assert.equal(
        JSON.stringify(sightengine400Result).includes(
          'sightengine-400-image.png'
        ),
        false,
        'Sightengine 400 payload should not leak original output URL'
      );
      assert.equal(
        sightengine400Hits,
        2,
        'Sightengine 400 paths should be covered by mock fetch'
      );

      const sightengineRequestLog = sightengine400Warnings.find(
        ([message]) => message === 'Sightengine moderation request failed'
      )?.[1] as Record<string, any> | undefined;
      assert.ok(
        sightengineRequestLog,
        'Sightengine HTTP failure should emit a request diagnostic log'
      );
      assert.equal(sightengineRequestLog.status, 400);
      assert.equal(sightengineRequestLog.requestMode, 'GET');
      assert.equal(sightengineRequestLog.endpointType, 'image');
      assert.match(sightengineRequestLog.body, /Bad media URL/);
      assert.equal(
        sightengineRequestLog.body.includes('token=secret'),
        false,
        'request diagnostic log must not leak signed URL query tokens'
      );
      assert.equal(
        sightengineRequestLog.body.includes('must-not-leak'),
        false,
        'request diagnostic log must not leak API secrets'
      );

      const moderationCheckLog = sightengine400Warnings.find(
        ([message, data]) =>
          message === 'generation moderation check failed' &&
          (data as Record<string, any> | undefined)?.checkType ===
            'output_image'
      )?.[1] as Record<string, any> | undefined;
      assert.ok(
        moderationCheckLog,
        'Sightengine HTTP failure should emit a moderation check log with provider and checkType'
      );
      assert.equal(moderationCheckLog.provider, 'sightengine');
      assert.equal(moderationCheckLog.checkType, 'output_image');
    } finally {
      console.warn = originalWarn;
      globalThis.fetch = guardedFetch;
    }

    console.log('output moderation smoke checks passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
