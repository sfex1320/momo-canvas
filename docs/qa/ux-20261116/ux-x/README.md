# ux-x 矢量重绘取消计时

## 复现

任务提供的主仓首跑在 99.4411 ms 送达取消，115.7 ms 时以 `AbortError` 结束。原测试因取消时间低于 100 ms 报错。

Windows、Node v24.14.0、libuv 1.51.0 上，最小脚本在同一个回调内同步忙约 20–22 ms，随后安排 `setTimeout(100)`，从安排前到回调时均用 `performance.now()` 计时。用 `setImmediate` 保持事件循环轮转以减少系统唤醒延迟。24 次中 22 次早于 100 ms，最早 **99.0960 ms**。完整输出记录了每次同步忙循环和回调耗时。 [复现脚本](repro-timer-clock.mjs) · [输出](repro-timer-clock.json)

该版本的 Node 会在插入定时器时刷新 libuv 的循环时间，调度仍使用整数毫秒。`performance.now()` 使用 `uv_hrtime()` 取得亚毫秒时间。两者精度差异可以解释本次提前触发。 [Node 定时器插入](https://github.com/nodejs/node/blob/v24.14.0/lib/internal/timers.js#L363-L377) · [Node 循环时间刷新](https://github.com/nodejs/node/blob/v24.14.0/src/env.cc#L1472-L1483) · [libuv 时钟](https://docs.libuv.org/en/v1.x/loop.html#c.uv_now) · [Node 高精度计时](https://github.com/nodejs/node/blob/v24.14.0/src/node_perf.cc#L284-L287)

## 改动

可跟踪改动仅一处。定时器每次触发后都用 `performance.now() - started` 计算剩余时间，未满 100 ms 就向上取整重排。终态增加 `firstTimerFireMs` 和 `timerRescheduleCount`，并断言 `abortDeliveredAtMs <= elapsedMs`。原有 `>=100`、`<1000`、`AbortError`、`rejected`、超时及预算断言均保留。 [测试脚本](../../../scripts/test-vector-reference-redraw-budget.mjs)

改前

```js
const started=performance.now();let abortDeliveredAtMs=null;
if(workerData.cancel)setTimeout(()=>{abortDeliveredAtMs=performance.now()-started;ctrl.abort();},100);
```

改后

```js
const cancelDelayMs = 100;
const started = performance.now();
let abortDeliveredAtMs = null;
let firstTimerFireMs = null;
let timerRescheduleCount = 0;
if (workerData.cancel) {
  const deliverAbort = () => {
    const elapsedMs = performance.now() - started;
    firstTimerFireMs ??= elapsedMs;
    const remainingMs = cancelDelayMs - elapsedMs;
    // 定时器按整数毫秒调度，送达前按记录耗时的时钟复核。
    if (remainingMs > 0) {
      timerRescheduleCount++;
      setTimeout(deliverAbort, Math.ceil(remainingMs));
      return;
    }
    abortDeliveredAtMs = elapsedMs;
    ctrl.abort();
  };
  setTimeout(deliverAbort, cancelDelayMs);
}
```

`before.mjs` 是编辑前的逐字节副本，SHA-256 为 `654748394fe6fd7b2dfbb6441e97ae20b2c1899effbd983ed6250e34c66fadce`。两版使用工作区里相同的 `referenceRedraw.ts`，其 SHA-256 前后一致。该测试改动的界面截图和旧画布、节点兼容检查均为不适用。 [改前副本](before.mjs)

## 验证命令

`TEMP`、`TMP`、`TMPDIR` 均显式指向 `work/build-cache/ux-x/tmp`。命令耗时含 Node 进程启动，Worker 计时从安排取消前开始。各轮原始 JSON 和进程输出分别保存在 `runs/` 对应子目录。 [验证脚本](verify.mjs) · [结果汇总](verification.json)

| 命令 | 退出码 | 耗时 (ms) | 结果 |
| --- | ---: | ---: | --- |
| `node work/build-cache/ux-x/repro-timer-clock.mjs` | 0 | 3038.62 | 22/24 次首次触发低于 100 ms |
| `node --check scripts/test-vector-reference-redraw-budget.mjs` | 0 | 86.18 | 语法检查通过 |
| `node scripts/test-p13-integ-driver.mjs` | 0 | 18814.53 | 驱动清单及计时敏感策略自测通过 |
| `git diff --check -- scripts/test-vector-reference-redraw-budget.mjs` | 0 | 139.01 | 差异检查通过 |
| `tasklist /FI "IMAGENAME eq node.exe" /FO CSV /NH` | 1 | 51.62 | 拒绝访问，进程列表核对受阻 |
| `node work/build-cache/ux-x/verify.mjs` | 1 | 42934.77 | 因 `tasklist` 退出 1，测试子命令均退出 0 |

### 改后单跑 30 次

`node scripts/test-vector-reference-redraw-budget.mjs` 连续执行，30/30 通过。第 18 次首次触发为 **99.6144 ms**，重排一次后在 **114.7738 ms** 送达，运行在 **128.5392 ms** 时以 `AbortError` 结束。 [第 18 次证据](runs/serial-18/occlusion-budget-result.json)

| 次数 | `firstTimerFireMs` (ms) | `abortDeliveredAtMs` (ms) | 重排次数 | Worker 结束 (ms) | 命令耗时 (ms) | 退出码 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 01 | 104.5155 | 104.5155 | 0 | 116.6116 | 569.15 | 0 |
| 02 | 100.4526 | 100.4526 | 0 | 115.4705 | 555.40 | 0 |
| 03 | 105.1625 | 105.1625 | 0 | 119.0704 | 566.03 | 0 |
| 04 | 108.9332 | 108.9332 | 0 | 122.1160 | 571.72 | 0 |
| 05 | 108.2531 | 108.2531 | 0 | 122.4797 | 571.82 | 0 |
| 06 | 112.4083 | 112.4083 | 0 | 112.7217 | 568.63 | 0 |
| 07 | 101.4925 | 101.4925 | 0 | 101.7681 | 551.25 | 0 |
| 08 | 110.3039 | 110.3039 | 0 | 115.3620 | 564.57 | 0 |
| 09 | 111.1625 | 111.1625 | 0 | 127.4568 | 572.92 | 0 |
| 10 | 106.6072 | 106.6072 | 0 | 106.9968 | 554.89 | 0 |
| 11 | 104.4888 | 104.4888 | 0 | 108.0673 | 552.99 | 0 |
| 12 | 104.4784 | 104.4784 | 0 | 104.7515 | 548.94 | 0 |
| 13 | 107.1595 | 107.1595 | 0 | 107.4730 | 550.25 | 0 |
| 14 | 110.6141 | 110.6141 | 0 | 125.0649 | 600.19 | 0 |
| 15 | 114.3136 | 114.3136 | 0 | 114.6161 | 701.31 | 0 |
| 16 | 106.3869 | 106.3869 | 0 | 120.9599 | 627.98 | 0 |
| 17 | 107.5226 | 107.5226 | 0 | 122.4894 | 570.35 | 0 |
| 18 | 99.6144 | 114.7738 | 1 | 128.5392 | 605.46 | 0 |
| 19 | 112.8006 | 112.8006 | 0 | 113.0800 | 562.79 | 0 |
| 20 | 106.5453 | 106.5453 | 0 | 120.0301 | 569.99 | 0 |
| 21 | 105.9644 | 105.9644 | 0 | 106.3045 | 559.87 | 0 |
| 22 | 101.2402 | 101.2402 | 0 | 112.7668 | 576.84 | 0 |
| 23 | 113.2755 | 113.2755 | 0 | 126.7929 | 580.74 | 0 |
| 24 | 104.0107 | 104.0107 | 0 | 104.2951 | 561.54 | 0 |
| 25 | 106.2309 | 106.2309 | 0 | 120.2831 | 580.93 | 0 |
| 26 | 101.3022 | 101.3022 | 0 | 115.7044 | 572.95 | 0 |
| 27 | 106.4781 | 106.4781 | 0 | 106.7456 | 557.78 | 0 |
| 28 | 111.7366 | 111.7366 | 0 | 112.0544 | 568.66 | 0 |
| 29 | 100.7444 | 100.7444 | 0 | 114.2761 | 566.60 | 0 |
| 30 | 113.8798 | 113.8798 | 0 | 128.0870 | 593.12 | 0 |

### 改后 CPU 满载 10 次

`node scripts/test-vector-reference-redraw-budget.mjs` 10/10 通过。按 24 个逻辑核启动 24 个 Node 忙循环子进程，由 Windows 调度。两版在同一组子进程持续运行时交替测试，`os.cpus()` 累计时间差测得该区间 CPU 整体忙碌率为 100.00%。结束后父进程关闭各子进程的输入管道并逐个等待 `close`，24 个退出码均为 0。系统拒绝 `tasklist` 访问，未能用进程列表独立复核。 [子进程 PID 和退出状态](verification.json) · [tasklist 输出](runs/tasklist-after/process.log)

| 次数 | `firstTimerFireMs` (ms) | `abortDeliveredAtMs` (ms) | 重排次数 | Worker 结束 (ms) | 命令耗时 (ms) | 退出码 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 01 | 108.6278 | 108.6278 | 0 | 108.9999 | 1263.36 | 0 |
| 02 | 106.0623 | 106.0623 | 0 | 120.6627 | 804.81 | 0 |
| 03 | 107.3518 | 107.3518 | 0 | 121.2534 | 844.37 | 0 |
| 04 | 110.0778 | 110.0778 | 0 | 124.7228 | 934.89 | 0 |
| 05 | 108.1145 | 108.1145 | 0 | 118.4089 | 938.97 | 0 |
| 06 | 106.3748 | 106.3748 | 0 | 120.2225 | 804.64 | 0 |
| 07 | 100.8950 | 100.8950 | 0 | 115.0998 | 859.00 | 0 |
| 08 | 102.1012 | 102.1012 | 0 | 105.8675 | 799.47 | 0 |
| 09 | 101.8032 | 101.8032 | 0 | 115.4730 | 841.50 | 0 |
| 10 | 114.4705 | 114.4705 | 0 | 128.8018 | 821.01 | 0 |

### 改前 CPU 满载 10 次

`node work/build-cache/ux-x/before.mjs` 10/10 通过。最早在 100.8309 ms 送达取消，这 10 次未复现低于 100 ms。旧版首次回调即发送取消，证据中只记录送达时间。

| 次数 | `abortDeliveredAtMs` (ms) | Worker 结束 (ms) | 命令耗时 (ms) | 退出码 |
| ---: | ---: | ---: | ---: | ---: |
| 01 | 105.5860 | 105.9228 | 1276.76 | 0 |
| 02 | 106.6975 | 121.2610 | 816.15 | 0 |
| 03 | 104.9131 | 105.3153 | 816.84 | 0 |
| 04 | 112.7419 | 115.4955 | 802.91 | 0 |
| 05 | 112.8665 | 113.2630 | 896.28 | 0 |
| 06 | 107.1874 | 120.5860 | 892.73 | 0 |
| 07 | 105.3825 | 105.8015 | 815.62 | 0 |
| 08 | 101.2986 | 115.2158 | 843.00 | 0 |
| 09 | 100.8309 | 115.5359 | 822.90 | 0 |
| 10 | 112.0136 | 115.8822 | 819.03 | 0 |

### `--budget-only` 3 次

`node scripts/test-vector-reference-redraw-budget.mjs --budget-only` 3/3 通过。三次均以包含「预算」的错误结束，状态为 `rejected`，`abortDeliveredAtMs` 和 `firstTimerFireMs` 均为 `null`，重排次数为 0。

| 次数 | Worker 结束 (ms) | 命令耗时 (ms) | 退出码 |
| ---: | ---: | ---: | ---: |
| 01 | 1879.4322 | 2338.68 | 0 |
| 02 | 1660.3161 | 2110.58 | 0 |
| 03 | 1710.0729 | 2167.06 | 0 |

