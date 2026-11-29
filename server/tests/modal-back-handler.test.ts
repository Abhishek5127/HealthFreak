import { NavigationManager } from '../../src/navigation/navigationManager';
import { ModalType, TabType } from '../../src/types';

interface FakeBackHandlerListener {
  id: number;
  callback: () => boolean;
}

class FakeBackHandler {
  private static nextId = 1;
  private static listeners: FakeBackHandlerListener[] = [];

  static addEventListener(eventName: string, handler: () => boolean): { remove: () => void } {
    if (eventName !== 'hardwareBackPress') {
      throw new Error(`Unsupported event: ${eventName}`);
    }
    const id = this.nextId++;
    this.listeners.push({ id, callback: handler });
    return {
      remove: () => {
        this.listeners = this.listeners.filter((l) => l.id !== id);
      },
    };
  }

  static triggerHardwareBackPress(): boolean {
    // In React Native, listeners are invoked in reverse registration order (last registered first).
    for (let i = this.listeners.length - 1; i >= 0; i--) {
      const handled = this.listeners[i].callback();
      if (handled) {
        return true; // event consumed, do not exit
      }
    }
    return false; // event unhandled, OS exits app
  }

  static clear(): void {
    this.listeners = [];
  }
}

export async function runModalBackHandlerTests(): Promise<void> {
  console.log('\n===============================================================');
  console.log('       MODAL HARDWARE BACK BUTTON SUITE (Item #11)             ');
  console.log('===============================================================\n');

  // Scenario 1: Single modal open (meal_scanner) closes without exiting app
  {
    const nav = new NavigationManager();
    nav.pushModal('meal_scanner', 'home');

    const res = nav.handleBackPress('home', 'meal_scanner');
    if (!res.handled || res.nextModal !== null || res.nextTab !== 'home') {
      throw new Error(`Scenario 1 failed: expected handled=true, nextModal=null, got ${JSON.stringify(res)}`);
    }
    console.log('✅ PASS: 1. Single modal (meal_scanner) dismisses cleanly on hardware back (handled=true)');
  }

  // Scenario 2: Stacked modals (meal_scanner -> meal_result) pop child first, then parent
  {
    const nav = new NavigationManager();
    nav.pushModal('meal_scanner', 'home');
    nav.pushModal('meal_result', 'home');

    // First back press: pops meal_result, leaves meal_scanner
    const res1 = nav.handleBackPress('home', 'meal_result');
    if (!res1.handled || res1.nextModal !== 'meal_scanner') {
      throw new Error(`Scenario 2 step 1 failed: expected nextModal=meal_scanner, got ${JSON.stringify(res1)}`);
    }

    // Second back press: pops meal_scanner, leaves null modal on home
    const res2 = nav.handleBackPress('home', 'meal_scanner');
    if (!res2.handled || res2.nextModal !== null) {
      throw new Error(`Scenario 2 step 2 failed: expected nextModal=null, got ${JSON.stringify(res2)}`);
    }
    console.log('✅ PASS: 2. Stacked modals pop in reverse order (meal_result -> meal_scanner -> none)');
  }

  // Scenario 3: Modal on non-home tab closes modal first, then switches to home tab, then exits
  {
    const nav = new NavigationManager();
    nav.pushTab('coach', 'home', null);
    nav.pushModal('schedule_call', 'coach');

    // 1st back: close modal on coach tab
    const res1 = nav.handleBackPress('coach', 'schedule_call');
    if (!res1.handled || res1.nextModal !== null || res1.nextTab !== 'coach') {
      throw new Error(`Scenario 3 step 1 failed: expected coach tab with null modal, got ${JSON.stringify(res1)}`);
    }

    // 2nd back: navigate from coach tab back to home
    const res2 = nav.handleBackPress('coach', null);
    if (!res2.handled || res2.nextTab !== 'home' || res2.nextModal !== null) {
      throw new Error(`Scenario 3 step 2 failed: expected switch to home tab, got ${JSON.stringify(res2)}`);
    }

    // 3rd back: on home tab with no modals -> returns handled=false (allows app exit)
    const res3 = nav.handleBackPress('home', null);
    if (res3.handled !== false) {
      throw new Error(`Scenario 3 step 3 failed: expected handled=false for app exit, got ${JSON.stringify(res3)}`);
    }
    console.log('✅ PASS: 3. Non-home modal flow: closes modal -> switches to home -> exits app');
  }

  // Scenario 4: All 12 supported modal types dismiss cleanly without exiting
  {
    const allModals: ModalType[] = [
      'onboarding',
      'checkin',
      'activity_session',
      'lab_report',
      'meal_scanner',
      'meal_result',
      'schedule_call',
      'incoming_call',
      'livekit_call',
      'activity_detail',
      'calendar_schedule',
      'fitness_journey',
    ];

    for (const modal of allModals) {
      const nav = new NavigationManager();
      nav.pushModal(modal, 'home');
      const res = nav.handleBackPress('home', modal);
      if (!res.handled || res.nextModal !== null) {
        throw new Error(`Scenario 4 failed for modal ${modal}: ${JSON.stringify(res)}`);
      }
    }
    console.log(`✅ PASS: 4. All ${allModals.length} modal types verified: hardware back dismisses top modal`);
  }

  // Scenario 5: Full fake BackHandler lifecycle simulation with listener hook
  {
    FakeBackHandler.clear();
    const nav = new NavigationManager();
    let currentTab: TabType = 'home';
    let currentModal: ModalType = null;

    // Simulate App.tsx registration
    const sub = FakeBackHandler.addEventListener('hardwareBackPress', () => {
      const res = nav.handleBackPress(currentTab, currentModal);
      if (res.handled) {
        currentTab = res.nextTab;
        currentModal = res.nextModal;
        return true;
      }
      return false;
    });

    // User opens lab_report modal
    currentModal = 'lab_report';
    nav.pushModal('lab_report', currentTab);

    // Press back button -> consumed, modal closed
    const back1Consumed = FakeBackHandler.triggerHardwareBackPress();
    if (!back1Consumed || currentModal !== null) {
      throw new Error('Scenario 5 failed on first back press');
    }

    // Press back button again at home -> unconsumed, app exit allowed
    const back2Consumed = FakeBackHandler.triggerHardwareBackPress();
    if (back2Consumed !== false) {
      throw new Error('Scenario 5 failed: expected unconsumed back press at root home');
    }

    sub.remove();
    console.log('✅ PASS: 5. Fake BackHandler lifecycle simulation passes (modal consumed, root unconsumed)');
  }

  console.log('\nModal Back Handler Tests: 5/5 passed\n');
}
