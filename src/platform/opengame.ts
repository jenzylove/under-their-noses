import { og } from '@opengamehq/sdk';

/**
 * The game's side of OpenGame. Nothing here is required: every call is fire and forget,
 * the game never waits on the platform, and outside OpenGame it all quietly does nothing.
 */
export const platform = {
  paused: false,
  private: { started: null as Promise<unknown> | null, ready: false },

  start(onPause: (p: boolean) => void, onMute: (m: boolean) => void) {
    try {
      this.private.started = og
        .init()
        .then(() => {
          og.onPause((p) => {
            this.paused = p;
            onPause(p);
          });
          og.audio.onHostMute((m) => onMute(m));
        })
        .catch(() => {});
    } catch {
      /* the game runs without the platform */
    }
  },

  /** the first frame the player can act in */
  ready() {
    if (this.private.ready) return;
    this.private.ready = true;
    void this.private.started?.then(() => {
      try {
        og.ready();
      } catch {
        /* fine */
      }
    });
  },

  unlock(id: Achievement) {
    void this.private.started?.then(() => og.achievements.unlock(id).catch(() => {}));
  },

  /** what one night at one venue took in, fee and tips */
  takings(dollars: number, venue: string) {
    void this.private.started?.then(() =>
      og
        .leaderboard('night_takings')
        .submit(Math.max(0, Math.round(dollars)), { label: venue.slice(0, 40) })
        .catch(() => {}),
    );
  },

  track(name: string, props: Record<string, string | number>) {
    try {
      og.track(name, props);
    } catch {
      /* fine */
    }
  },
};

export type Achievement = 'first_gasp' | 'whole_house' | 'clean_show' | 'starfall' | 'bullet_catch';
