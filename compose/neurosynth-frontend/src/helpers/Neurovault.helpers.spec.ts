import { toHttpsUrl } from './Neurovault.helpers';

describe('toHttpsUrl', () => {
    it('switches an http url to https', () => {
        expect(toHttpsUrl('http://neurovault.org/media/images/1/map.nii.gz')).toBe(
            'https://neurovault.org/media/images/1/map.nii.gz'
        );
    });

    it('leaves an https url as it is', () => {
        expect(toHttpsUrl('https://neurovault.org/media/images/1/map.nii.gz')).toBe(
            'https://neurovault.org/media/images/1/map.nii.gz'
        );
    });
});
