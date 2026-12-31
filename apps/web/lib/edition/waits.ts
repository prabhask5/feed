// The sign of a wait (spec 23): ink runs along the foot of what was pressed, as it does along the rule
// for a thought that is sent, for as long as its answer takes. It is a movement of the style sheet's, so
// a busy page does not stop it, and nothing is seen of a wait under 120 ms.

/** Whether what was pressed still has its answer to come: a second press is not another question. */
export const isWaiting = (at: Element): boolean => at.hasAttribute("data-waits");

/**
 * Shows on `at` that `work` is under way. `stays`: whether to leave it so with this answer, for what is
 * about to go from the page.
 */
export async function waits<T>(
  at: Element,
  work: () => Promise<T>,
  stays?: (answer: T) => boolean,
): Promise<T> {
  at.setAttribute("data-waits", "");
  at.ariaBusy = "true";
  let isLeft = false;
  try {
    const answer = await work();
    isLeft = stays?.(answer) ?? false;
    return answer;
  } finally {
    if (!isLeft) {
      at.removeAttribute("data-waits");
      at.ariaBusy = null;
    }
  }
}
