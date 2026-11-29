import { TabType, ModalType } from '../types';

export interface NavigationEntry {
  tab: TabType;
  modal: ModalType;
}

export interface BackNavigationResult {
  handled: boolean;
  nextTab: TabType;
  nextModal: ModalType;
}

/**
 * Pure navigation state and back-stack manager.
 * Enforces:
 * 1. Hardware back button closes active modal first (returning handled=true).
 * 2. Nested modals pop back to parent modal (returning handled=true).
 * 3. Non-home tabs navigate back to 'home' tab (returning handled=true).
 * 4. Only when at 'home' tab with zero active modals does hardware back return handled=false (permitting OS app exit).
 */
export class NavigationManager {
  private stack: NavigationEntry[];
  private readonly maxDepth: number;

  constructor(initialStack?: NavigationEntry[], maxDepth: number = 50) {
    this.stack =
      initialStack && initialStack.length > 0
        ? [...initialStack]
        : [{ tab: 'home', modal: null }];
    this.maxDepth = maxDepth;
  }

  public getStack(): readonly NavigationEntry[] {
    return [...this.stack];
  }

  public pushTab(tab: TabType, currentActiveTab: TabType, currentActiveModal: ModalType): boolean {
    const top = this.stack[this.stack.length - 1];
    if (
      top &&
      top.tab === tab &&
      top.modal === null &&
      currentActiveTab === tab &&
      currentActiveModal === null
    ) {
      return false;
    }
    this.stack.push({ tab, modal: null });
    this.trimStack();
    return true;
  }

  public pushModal(modal: ModalType, currentActiveTab: TabType): void {
    if (!modal) {
      this.dismissAllModals();
      return;
    }
    const top = this.stack[this.stack.length - 1];
    if (!top || top.tab !== currentActiveTab || top.modal !== modal) {
      this.stack.push({ tab: currentActiveTab, modal });
      this.trimStack();
    }
  }

  public dismissAllModals(): void {
    while (this.stack.length > 1 && this.stack[this.stack.length - 1].modal !== null) {
      this.stack.pop();
    }
  }

  public removeModalFromStack(modal: ModalType): void {
    while (this.stack.length > 1 && this.stack[this.stack.length - 1].modal === modal) {
      this.stack.pop();
    }
  }

  public getTopEntry(): NavigationEntry {
    return this.stack[this.stack.length - 1] || { tab: 'home', modal: null };
  }

  public handleBackPress(
    currentActiveTab: TabType,
    currentActiveModal: ModalType
  ): BackNavigationResult {
    // 1. Pop stack until top differs from current state
    while (this.stack.length > 1) {
      const top = this.stack[this.stack.length - 1];
      if (top.tab === currentActiveTab && top.modal === currentActiveModal) {
        this.stack.pop();
      } else {
        break;
      }
    }

    // 2. Peek next target entry on stack
    if (this.stack.length > 0) {
      const target = this.stack[this.stack.length - 1];
      if (target.tab !== currentActiveTab || target.modal !== currentActiveModal) {
        return {
          handled: true,
          nextTab: target.tab,
          nextModal: target.modal,
        };
      }
    }

    // 3. Fallback: if a modal is still visually open, dismiss it
    if (currentActiveModal !== null) {
      return {
        handled: true,
        nextTab: currentActiveTab,
        nextModal: null,
      };
    }

    // 4. Fallback: if on a non-home tab, return to home
    if (currentActiveTab !== 'home') {
      this.stack = [{ tab: 'home', modal: null }];
      return {
        handled: true,
        nextTab: 'home',
        nextModal: null,
      };
    }

    // 5. On 'home' tab with no modal -> Not handled, exit app
    return {
      handled: false,
      nextTab: 'home',
      nextModal: null,
    };
  }

  private trimStack(): void {
    if (this.stack.length > this.maxDepth) {
      this.stack.splice(0, this.stack.length - this.maxDepth);
    }
  }
}
