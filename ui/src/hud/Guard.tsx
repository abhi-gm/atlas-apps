import { Component, type ReactNode, Suspense } from "react";

/** One broken part disappears and says so in the console. The rest of the HUD keeps working. */
export class Guard extends Component<
  { name: string; otherwise?: ReactNode; children: ReactNode },
  { broken: boolean }
> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`The part "${this.props.name}" broke and was taken off the screen.`, error);
  }

  render() {
    if (this.state.broken) return this.props.otherwise ?? null;
    return <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}
