import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('ai_knowledge_documents')
@Index('idx_ai_kb_shop_active', ['shopId', 'isActive'])
@Index('idx_ai_kb_shop_category', ['shopId', 'category'])
export class AiKnowledgeDocumentEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title: string;

  @Column({ name: 'category', type: 'varchar', length: 64, default: 'POLICY' })
  category: string;

  @Column({ name: 'content_markdown', type: 'longtext' })
  contentMarkdown: string;

  @Column({ name: 'keywords_json', type: 'json', nullable: true, default: null })
  keywordsJson: string[] | null;

  @Column({ name: 'chunk_count', type: 'int', default: 1 })
  chunkCount: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;
}
