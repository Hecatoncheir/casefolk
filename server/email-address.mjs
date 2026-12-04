const mailbox = /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,63}$/i;

export const validMailbox = value => typeof value === 'string' && value.length <= 254 && mailbox.test(value);
