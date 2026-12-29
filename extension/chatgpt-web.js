import {dotPurpose} from './dot-purpose.js';
import {voiceSession} from './voice-session.js';

// Experimental control signatures, not a claim of compatibility. Require
// a service action identifier AND consistent, explicit accessible wording.
// Dictation and generic microphone controls are deliberately absent.
export const chatgptWeb={
  automatic:true,purpose:dotPurpose,control:voiceSession,
  rules:{
    family:'chatgpt-web',key:'__asaChatGPTOwner060',action:'data-testid',
    thread:'main',selector:'button',
    exclude:'article,[data-testid="assistant-message"],[data-testid^="conversation-turn-"],[data-message-id]',
    // Existing personal chats also render a primary action with no test ID.
    // These markers were observed together in an idle thread, not in a call.
    composer:{
      voice:'data-composer-voice-start',primary:'data-composer-primary-action',
      trailing:'[data-composer-trailing-controls="true"]',
      form:'form[data-chatgpt-composer][data-composer-placement="thread"][data-thread-find-composer="true"]',
      editor:'div.ProseMirror[contenteditable="true"][data-composer-markdown][role="textbox"][aria-multiline="true"]'
    },
    start:{
      container:'form,[data-testid="composer"],[data-testid="chat-composer"]',
      ids:['composer-speech-button','composer-voice-button','voice-mode-button','start-voice-button',
        'start-voice-mode-button','start-voice-mode','start-voice-conversation-button'],
      names:['start voice mode','start voice','start voice conversation','use voice mode',
        '音声モードを開始','音声モードを開始する','ボイスモードを開始','音声会話を開始','音声での会話を開始','音声モードを使用する']
    },
    end:{
      ids:['end-voice-button','end-voice-mode','end-voice-mode-button','voice-mode-end-button',
        'end-voice-conversation-button','voice-conversation-end-button','end-conversation-button'],
      names:['end voice mode','exit voice mode','end voice conversation','end conversation','end call',
        '音声モードを終了','音声モードを終了する','音声モードを閉じる','ボイスモードを終了','音声会話を終了','会話を終了','通話を終了']
    }
  }
};
