import { useEffect, useRef } from 'react';
import type { ViewTransitionDirection } from '@tuwibu/fluentkit-react';

// Which way the next route change should animate, for fk `ViewTransition`.
//
// Navigation itself is left entirely to react-router — this only *observes* clicks
// (capture phase, before the router commits) and remembers the direction the link asked
// for. Links opt in via data-nav-direction="forward" (group → filtered child list) or
// "back" (Back-to-Groups buttons); everything else — sidebar jumps, generic links — is
// 'vertical'. Browser back/forward is 'backward'.
export function useNavDirection(): ViewTransitionDirection {
  const direction = useRef<ViewTransitionDirection>('vertical');

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      const explicit = anchor?.dataset.navDirection;
      direction.current =
        explicit === 'forward' ? 'forward' : explicit === 'back' ? 'backward' : 'vertical';
    };
    const onPop = () => {
      direction.current = 'backward';
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  // Read at render time of the *new* route: the click handler has already run by then.
  return direction.current;
}
