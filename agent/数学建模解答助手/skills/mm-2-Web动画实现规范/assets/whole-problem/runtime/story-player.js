globalThis.S2Story = {
  create({ steps, duration = 5000, onStep, onStatus = () => {} }) {
    let index = 0;
    let status = 'idle';
    let remaining = duration;
    let deadline = 0;
    let timer;

    const player = {
      get index() { return index; },
      get status() { return status; },
      get remainingMs() { return status === 'playing' ? Math.max(0, deadline - performance.now()) : remaining; },
      play() {
        if (status === 'playing' || status === 'disposed') return;
        if (status === 'finished') { index = 0; remaining = duration; status = 'idle'; }
        const first = status === 'idle';
        status = 'playing';
        if (first) onStep(steps[index], index);
        onStatus(status, index);
        schedule();
      },
      pause() {
        if (status !== 'playing') return;
        remaining = Math.max(0, deadline - performance.now());
        clearTimeout(timer);
        status = 'paused';
        onStatus(status, index);
      },
      replay() {
        if (status === 'disposed') return;
        clearTimeout(timer);
        index = 0;
        remaining = duration;
        status = 'idle';
        player.play();
      },
      dispose() {
        clearTimeout(timer);
        status = 'disposed';
      }
    };

    function schedule() {
      deadline = performance.now() + remaining;
      timer = setTimeout(advance, remaining);
    }

    function advance() {
      if (index === steps.length - 1) {
        remaining = 0;
        status = 'finished';
        onStatus(status, index);
        return;
      }
      index += 1;
      remaining = duration;
      onStep(steps[index], index);
      schedule();
    }

    return player;
  }
};
