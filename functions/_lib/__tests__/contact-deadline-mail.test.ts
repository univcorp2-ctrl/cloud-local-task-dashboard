import {it,expect} from 'vitest';
import {contactProgress,directRef} from '../../api/property-evidence';
it('normalizes legacy decimal Gmail thread to hexadecimal and preserves mailbox',()=>{
 expect(directRef({thread_ref:'https://mail.google.com/mail/?authuser=fixture%40gmail.com#all/thread-f:1882246091527849957'})).toBe('https://mail.google.com/mail/u/?authuser=fixture%40gmail.com#all/1a1f14d9016287e5');
 expect(directRef({thread_ref:'https://mail.google.com/mail/u/?authuser=fixture%40gmail.com#all/1a1f1a4643584d98'})).toContain('#all/1a1f1a4643584d98');
 expect(directRef({thread_ref:'https://mail.google.com/mail/u/0/#search/fixture'})).toBe('');
 expect(directRef({message_id:'1234567890abcdef',source:'gmail'})).toBe('');
});
it('shows expired JST deadline and moves received cases to internal review, not resend',()=>{
 const now=new Date('2026-11-29T05:04:00Z');
 const p=contactProgress([{result:'sent',next_follow:'2026-11-22'},{result:'docs_received'}],'',now);
 expect(p.overdueDays).toBe(7);expect(p.nextAction).toContain('既受領');expect(p.resend).toContain('再請求しない');
 expect(contactProgress([{result:'sold',next_follow:'2026-11-22'}],'',now).overdueDays).toBe(0);
});
