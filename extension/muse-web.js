import {musePurpose} from './muse-purpose.js';
import {voiceSession} from './voice-session.js';

// Only serializable, extension-owned rules cross into the isolated world.
// The idle UI was observed on muse.ai. End IDs are candidates until verified
// in a user-initiated call. Require an independent matching accessible label.
export const museWeb={
  automatic:true,purpose:musePurpose,control:voiceSession,
  rules:{
    url:'https://muse.ai/', key:'__asaMuseOwner050',
    thread:'[data-testid="hatch-thread-row"][aria-current="page"]',
    names:['メインチャット','main chat'],
    route:'[data-hatch-route-key]',pane:'[data-hatch-chat-content="true"]',
    log:'#hatch-chat-scroll [data-hatch-chat-column][role="log"]',
    selector:'button',
    exclude:'[data-message-item],#hatch-chat-scroll,[data-hatch-composer-root],[data-testid="hatch-thread-row"]',
    action:'data-pel-click',
    start:{
      container:'[data-testid="hatch-chat-trailing-controls"]',
      ids:['voice_start_call'],
      names:['通話','通話を開始','音声通話を開始','ボイスモードを開始','call','start call','start voice call','start voice mode']
    },
    end:{
      ids:['voice_end_call','voice_stop_call','voice_hang_up','voice_hangup','voice_leave_call','voice_disconnect_call'],
      names:['通話を終了','通話終了','音声通話を終了','通話を切る','電話を切る','ボイスモードを終了','終了','end call','end voice call','hang up','end voice mode','leave call','disconnect','end']
    }
  }
};
